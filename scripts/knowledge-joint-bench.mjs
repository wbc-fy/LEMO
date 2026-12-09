#!/usr/bin/env node
/**
 * P2-F3/F4：真实联合运行（Next + PocketBase + 正式知识服务 + fake provider）。
 *
 * 资源组模拟：
 * - 2C2G 规格按“整套共享预算”分配给各服务上限（总和 ≤ 1736MiB / 2 CPU），
 *   不是给每个容器完整的 2C2G；
 * - 4C4G 同理（总和 ≤ 4096MiB / 4 CPU）。
 * Docker Desktop 的 cgroup 文件系统只读，无法建父 cgroup，因此用同一 Docker 网络内
 * 各服务上限之和表达共享预算，并在采样中记录“整体内存和 / CPU 和”。
 *
 * 采集：冷启动、热态、并发、取消、知识服务断开/恢复、索引版本异常、429 与内部错误分开统计；
 * 每 250ms 采样 docker stats（各容器与总和），结束时读 OOMKilled/RestartCount。
 *
 * 用法：
 *   node scripts/knowledge-joint-bench.mjs --profile 2c2g --modes off,shadow,answer
 *   node scripts/knowledge-joint-bench.mjs --profile 4c4g --repeats 5
 * 前置：docker 可用；lemo-web:p2f、lemo-pb:p2f、lemo-knowledge:p2f 已构建；
 *      .p2f-index/knowledge.db 为通过正式检查的索引；模型目录含 bge-small-zh-v1.5。
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const profileName = arg("--profile", "2c2g");
const modes = arg("--modes", "off,shadow,answer").split(",").filter(Boolean);
const repeats = Number(arg("--repeats", "3"));
const outDir = path.resolve(arg("--out", path.join(root, "docs/audit/experiments")));
const modelDir = process.env.LEMO_MODEL_DIR || (process.platform === "win32" ? "E:\\LEMO-models" : "/opt/LEMO-models");
const indexSource = path.join(root, ".p2f-index", "knowledge.db");
const fakeScript = path.join(root, "scripts/fake-provider.mjs");
const internalSecret = randomBytes(24).toString("hex");
const superEmail = "bench-super@lemo.invalid";
const superPassword = "bench-super-" + randomBytes(8).toString("hex");
const userPassword = "bench-user-" + randomBytes(8).toString("hex");

const PROFILES = {
  "2c2g": {
    label: "2 vCPU / 1736MiB",
    cpus: 2,
    memMiB: 1736,
    services: {
      web: { cpus: 0.8, mem: 768 },
      pb: { cpus: 0.4, mem: 384 },
      knowledge: { cpus: 0.6, mem: 512 },
      fake: { cpus: 0.2, mem: 64 },
    },
  },
  "4c4g": {
    label: "4 vCPU / 4096MiB",
    cpus: 4,
    memMiB: 4096,
    services: {
      web: { cpus: 1.5, mem: 1536 },
      pb: { cpus: 0.6, mem: 768 },
      knowledge: { cpus: 1.7, mem: 1536 },
      fake: { cpus: 0.2, mem: 128 },
    },
  },
};
const profile = PROFILES[profileName];
if (!profile) {
  console.error(`未知 profile：${profileName}`);
  process.exit(2);
}
const sumMem = Object.values(profile.services).reduce((sum, item) => sum + item.mem, 0);
const sumCpu = Object.values(profile.services).reduce((sum, item) => sum + item.cpus, 0);
if (sumMem > profile.memMiB + 0.001 || sumCpu > profile.cpus + 0.001) {
  console.error(`资源组分配超过预算：${sumMem}MiB/${sumCpu}cpu > ${profile.memMiB}/${profile.cpus}`);
  process.exit(2);
}

const runId = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
const prefix = `lemo-p2f-${profileName}-${runId}`;
const net = `${prefix}-net`;
const containers = [];
const raw = {
  runId,
  profile: profileName,
  profileLabel: profile.label,
  budget: { cpus: profile.cpus, memMiB: profile.memMiB, services: profile.services },
  modes,
  repeats,
  createdAt: new Date().toISOString(),
  environment: dockerVersion(),
  modesData: {},
  faults: {},
  resource: {},
  observations: [],
};

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    encoding: "utf8",
    timeout: options.timeout ?? 120_000,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function docker(args, options) {
  const result = run("docker", args, options);
  if (result.status !== 0) {
    throw new Error(`docker ${args.join(" ")} 失败：${(result.stderr || result.stdout).slice(0, 800)}`);
  }
  return result.stdout.trim();
}

function dockerVersion() {
  const version = run("docker", ["version", "--format", "{{.Server.Version}}"]).stdout.trim();
  const info = run("docker", ["info", "--format", "{{.NCPU}} {{.MemTotal}}"]).stdout.trim().split(" ");
  return { docker: version, hostCpus: Number(info[0]), hostMemBytes: Number(info[1]) };
}

function cleanup() {
  for (const name of containers.splice(0).reverse()) {
    run("docker", ["rm", "-f", name], { timeout: 60_000 });
  }
  run("docker", ["network", "rm", net], { timeout: 30_000 });
}
process.on("exit", cleanup);

function ensureImages() {
  for (const image of ["lemo-web:p2f", "lemo-pb:p2f", "lemo-knowledge:p2f"]) {
    const result = run("docker", ["image", "inspect", image]);
    if (result.status !== 0) throw new Error(`缺少镜像 ${image}；先构建`);
  }
  if (!existsSync(indexSource)) throw new Error(`缺少正式索引 ${indexSource}`);
  if (!existsSync(path.join(modelDir, "bge-small-zh-v1.5", "MANIFEST.json"))) {
    throw new Error(`缺少模型目录 ${modelDir}`);
  }
}

function startContainer(name, image, options = {}) {
  const limits = profile.services[options.service];
  const argsList = [
    "run", "-d", "--name", name, "--network", net,
    "--cpus", String(limits.cpus), "--memory", `${limits.mem}m`,
    "--memory-swap", `${limits.mem}m`,
  ];
  for (const [key, value] of Object.entries(options.env ?? {})) argsList.push("-e", `${key}=${value}`);
  for (const mount of options.mounts ?? []) argsList.push("-v", mount);
  if (options.ports) for (const port of options.ports) argsList.push("-p", port);
  argsList.push(image, ...(options.command ?? []));
  const id = docker(argsList, { timeout: 180_000 });
  containers.push(name);
  return id;
}

async function waitFor(label, url, timeoutMs = 120_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1_500) });
      if (res.ok) return Date.now() - started;
    } catch {
      /* 未就绪 */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${label} 未就绪：${url}`);
}

function knowledgeHealth(name) {
  const result = run("docker", [
    "exec", name, "python", "-c",
    "import json,urllib.request; print(json.dumps(json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz', timeout=3))))",
  ], { timeout: 10_000 });
  if (result.status !== 0) return null;
  try {
    return JSON.parse(result.stdout.trim());
  } catch {
    return null;
  }
}

async function waitKnowledge(name, timeoutMs = 120_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const health = knowledgeHealth(name);
    if (health?.status === "ok") return { elapsedMs: Date.now() - started, health };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("知识服务未就绪");
}

function parseMiB(value) {
  const match = /([\d.]+)\s*(B|KiB|MiB|GiB)/.exec(value);
  if (!match) return 0;
  const amount = Number(match[1]);
  return amount * { B: 1 / 1048576, KiB: 1 / 1024, MiB: 1, GiB: 1024 }[match[2]];
}

function sampleResources(names) {
  const format = "{{.Name}}|{{.MemUsage}}|{{.CPUPerc}}";
  const result = run("docker", ["stats", "--no-stream", "--format", format, ...names], { timeout: 20_000 });
  const perContainer = {};
  let memMiB = 0;
  let cpuPerc = 0;
  for (const line of result.stdout.trim().split("\n")) {
    const [name, memUsage, cpu] = line.split("|");
    const used = parseMiB(String(memUsage).split("/")[0]);
    const percent = Number(String(cpu).replace("%", "")) || 0;
    perContainer[name] = { memMiB: Math.round(used * 10) / 10, cpuPerc: percent };
    memMiB += used;
    cpuPerc += percent;
  }
  return { at: new Date().toISOString(), perContainer, memMiB: Math.round(memMiB * 10) / 10, cpuPerc };
}

function startSampler(names, samples, pbLatency = []) {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      samples.push(sampleResources(names));
    } catch {
      /* 容器切换瞬间可能失败，忽略单次 */
    }
    try {
      const started = performance.now();
      await fetch("http://127.0.0.1:18090/api/health", { signal: AbortSignal.timeout(2_000) });
      pbLatency.push(Math.round((performance.now() - started) * 10) / 10);
    } catch {
      /* PB 探测失败单独忽略，不伪装成成功样本 */
    }
    setTimeout(tick, 250);
  };
  void tick();
  return () => {
    stopped = true;
  };
}

function cgroupStats(name) {
  const result = run("docker", [
    "exec", name, "sh", "-c",
    "cat /sys/fs/cgroup/cpu.stat 2>/dev/null; echo ---; cat /sys/fs/cgroup/memory.peak 2>/dev/null; cat /sys/fs/cgroup/memory.max 2>/dev/null",
  ], { timeout: 10_000 });
  if (result.status !== 0) return null;
  const [cpuPart, memPart] = result.stdout.split("---");
  const cpu = {};
  for (const line of (cpuPart ?? "").trim().split("\n")) {
    const [key, value] = line.trim().split(/\s+/);
    if (key && value && Number.isFinite(Number(value))) cpu[key] = Number(value);
  }
  const [peak, max] = (memPart ?? "").trim().split(/\s+/);
  return {
    nrThrottled: cpu.nr_throttled ?? null,
    throttledUsec: cpu.throttled_usec ?? null,
    memoryPeakBytes: peak && Number.isFinite(Number(peak)) ? Number(peak) : null,
    memoryMaxBytes: max && Number.isFinite(Number(max)) ? Number(max) : null,
  };
}

function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

async function pbAuth(base, identity, password) {
  const res = await fetch(`${base}/api/collections/_superusers/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity, password }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new Error(`超管登录失败：HTTP ${res.status}`);
  return body.token;
}

async function pbRequest(base, method, pathname, token, body) {
  const res = await fetch(base + pathname, {
    method,
    headers: {
      ...(token ? { Authorization: token } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
}

function parseSse(text) {
  const events = [];
  for (const block of text.split("\n\n")) {
    let event = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7).trim();
      else if (line.startsWith("data: ")) data = line.slice(6);
    }
    if (!data) continue;
    try {
      events.push({ event, data: JSON.parse(data) });
    } catch {
      /* 忽略坏块 */
    }
  }
  return events;
}

async function chat({ base, token, message, requestId, abortAfterMs }) {
  const controller = new AbortController();
  const started = performance.now();
  let firstTokenMs = null;
  let startEventMs = null;
  let doneEventMs = null;
  let first = null;
  let text = "";
  let status = 0;
  let aborted = false;
  let timer;
  if (abortAfterMs) {
    timer = setTimeout(() => {
      aborted = true;
      controller.abort();
    }, abortAfterMs);
  }
  try {
    const res = await fetch(`${base}/api/agent/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message, requestId }),
      signal: controller.signal,
    });
    status = res.status;
    if (!res.body) {
      return { status, startEventMs, doneEventMs, firstTokenMs, totalMs: performance.now() - started, aborted, text, events: [] };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (firstTokenMs === null) firstTokenMs = performance.now() - started;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        if (startEventMs === null && block.includes("event: start")) startEventMs = performance.now() - started;
        if (block.includes("event: done")) doneEventMs = performance.now() - started;
        if (block.includes("event: text_delta")) {
          const line = block.split("\n").find((item) => item.startsWith("data: "));
          if (line) {
            try {
              text += String(JSON.parse(line.slice(6)).text ?? "");
            } catch {
              /* 忽略 */
            }
          }
        }
      }
    }
    const events = parseSse(buffer);
    first = events;
    return { status, startEventMs, doneEventMs, firstTokenMs, totalMs: performance.now() - started, aborted, text, events };
  } catch (error) {
    return {
      status,
      startEventMs,
      doneEventMs,
      firstTokenMs,
      totalMs: performance.now() - started,
      aborted,
      error: String(error?.message ?? error),
      text,
      events: first ?? [],
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function metricsRows(base, token, requestIds) {
  const rows = [];
  for (const requestId of requestIds) {
    const result = await pbRequest(
      base,
      "GET",
      `/api/collections/agent_usage_requests/records?perPage=1&filter=${encodeURIComponent(`requestId = "${requestId}"`)}`,
      token,
    );
    if (result.status === 200 && result.body?.items?.[0]) rows.push(result.body.items[0]);
  }
  return rows;
}

async function startStack() {
  docker(["network", "create", net], { timeout: 60_000 });
  const baseDir = path.join(root, ".p2f-bench", prefix);
  rmSync(baseDir, { recursive: true, force: true });
  const indexDir = path.join(baseDir, "index");
  mkdirSync(indexDir, { recursive: true });
  cpSync(indexSource, path.join(indexDir, "knowledge.db"));
  startContainer(`${prefix}-fake`, "node:22-alpine", {
    service: "fake",
    env: { FAKE_PROVIDER_PORT: "9999", FAKE_PROVIDER_DELAY_MS: "600" },
    mounts: [`${fakeScript}:/app/fake.mjs:ro`],
    command: ["node", "/app/fake.mjs"],
  });
  startContainer(`${prefix}-pb`, "lemo-pb:p2f", {
    service: "pb",
    env: {
      SUPERUSER_EMAIL: superEmail,
      SUPERUSER_PASSWORD: superPassword,
      LEMO_INTERNAL_SECRET: internalSecret,
      LEMO_AI_DAILY_LIMIT: "1000",
      LEMO_AI_GLOBAL_DAILY_LIMIT: "10000",
      LEMO_SECURITY_STRICT: "0",
      LEMO_ALLOW_DEMO: "0",
    },
    ports: ["127.0.0.1:18090:8090"],
  });
  await waitFor("PocketBase", "http://127.0.0.1:18090/api/health", 180_000);
  const knowledgeStarted = Date.now();
  startContainer(`${prefix}-knowledge`, "lemo-knowledge:p2f", {
    service: "knowledge",
    env: {
      KNOWLEDGE_MODE: "formal",
      KNOWLEDGE_NAMESPACE: "docs/help",
      KNOWLEDGE_ENGINE: "hybrid",
      KNOWLEDGE_EMBEDDER: "onnx",
      KNOWLEDGE_MODEL_DIR: "/models/bge-small-zh-v1.5",
    },
    mounts: [
      `${path.join(root, "docs/help")}:/app/docs/help:ro`,
      `${modelDir}:/models:ro`,
      `${indexDir}:/data`,
    ],
  });
  const knowledgeName = `${prefix}-knowledge`;
  const ready = await waitKnowledge(knowledgeName, 180_000);
  const health = ready.health;
  raw.knowledge = { coldStartMs: Date.now() - knowledgeStarted, coldWaitMs: ready.elapsedMs, health };
  if (health.mode !== "formal" || health.auth_health !== "ok" || health.docs !== 20 || health.chunks !== 59) {
    throw new Error(`知识服务未按正式索引启动：${JSON.stringify(health)}`);
  }
  const superToken = await pbAuth("http://127.0.0.1:18090", superEmail, superPassword);
  async function createUser(handle) {
    const email = `${handle}@lemo.invalid`;
    await pbRequest("http://127.0.0.1:18090", "POST", "/api/collections/users/records", superToken, {
      email,
      handle,
      name: handle,
      password: userPassword,
      passwordConfirm: userPassword,
      verified: true,
      emailVisibility: false,
    });
    const login = await fetch("http://127.0.0.1:18090/api/collections/users/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: handle, password: userPassword }),
    });
    const loginBody = await login.json();
    if (!login.ok || !loginBody.token) throw new Error(`用户登录失败 ${handle}：${login.status}`);
    return { token: loginBody.token, id: loginBody.record.id };
  }
  const pool = [];
  for (let i = 0; i < 8; i += 1) pool.push(await createUser(`bench_user_${i}`));
  let cursor = 0;
  raw.agentUsers = pool.map((user) => user.id);
  return { superToken, pool, nextToken: () => pool[(cursor += 1) % pool.length].token };
}

const webPort = 13000;
function startWeb(mode, extraEnv = {}) {
  docker(["rm", "-f", `${prefix}-web`], { timeout: 30_000 });
  const index = containers.indexOf(`${prefix}-web`);
  if (index >= 0) containers.splice(index, 1);
  startContainer(`${prefix}-web`, "lemo-web:p2f", {
    service: "web",
    env: {
      LEMO_PB_SERVER_URL: `http://${prefix}-pb:8090`,
      LEMO_INTERNAL_SECRET: internalSecret,
      LEMO_AGENT_ENABLED: "true",
      LEMO_AI_PROVIDER: "zhipu",
      LEMO_AI_MODEL: "fake-model",
      LEMO_AI_FALLBACK_MODEL: "fake-model",
      LEMO_AI_BASE_URL: `http://${prefix}-fake:9999/v1`,
      LEMO_AI_API_KEY: "fake-key",
      LEMO_AI_MAX_CONCURRENT: "2",
      LEMO_AI_DAILY_LIMIT: "1000",
      LEMO_AI_GLOBAL_DAILY_LIMIT: "10000",
      LEMO_AI_TIMEOUT_MS: "30000",
      LEMO_KNOWLEDGE_ENABLED: "true",
      LEMO_KNOWLEDGE_MODE: mode,
      LEMO_KNOWLEDGE_URL: `http://${prefix}-knowledge:8091`,
      LEMO_KNOWLEDGE_TIMEOUT_MS: "1500",
      LEMO_KNOWLEDGE_TOP_K: "5",
      LEMO_SECURITY_STRICT: "0",
      ...extraEnv,
    },
    ports: [`127.0.0.1:${webPort}:3000`],
  });
}

async function waitWeb() {
  return waitFor("web", `http://127.0.0.1:${webPort}/login`, 180_000);
}

function knowledgeRequestCounts() {
  const result = run("docker", ["logs", `${prefix}-knowledge`], { timeout: 20_000 });
  const text = `${result.stdout}\n${result.stderr}`;
  const count = (needle) => text.split(needle).length - 1;
  return {
    retrieve: count("POST /v1/retrieve"),
    health: count("GET /healthz"),
  };
}

async function runMode(mode, tokens) {
  const data = { mode, requests: [], samples: [], pbLatency: [], metrics: [], coldStartMs: null, webReadyMs: null };
  raw.observations.push(`start ${mode}`);
  startWeb(mode);
  data.webReadyMs = await waitWeb();
  const before = knowledgeRequestCounts();
  const names = [`${prefix}-web`, `${prefix}-pb`, `${prefix}-knowledge`, `${prefix}-fake`];
  const stopSampler = startSampler(names, data.samples, data.pbLatency);
  const requestIds = [];
  try {
    const coldId = `bench-${profileName}-${mode}-cold-${randomBytes(3).toString("hex")}`;
    requestIds.push(coldId);
    const cold = await chat({
      base: `http://127.0.0.1:${webPort}`,
      token: tokens.nextToken(),
      message: "发布笔记最多几张图",
      requestId: coldId,
    });
    data.coldStartMs = cold.totalMs;
    data.requests.push({ kind: "cold", ...cold });
    for (let i = 0; i < repeats; i += 1) {
      const hotId = `bench-${profileName}-${mode}-hot-${i}-${randomBytes(3).toString("hex")}`;
      requestIds.push(hotId);
      const hot = await chat({
        base: `http://127.0.0.1:${webPort}`,
        token: tokens.nextToken(),
        message: "发布笔记最多几张图",
        requestId: hotId,
      });
      data.requests.push({ kind: "hot", ...hot });
    }
  } finally {
    stopSampler();
  }
  data.metrics = await metricsRows("http://127.0.0.1:18090", tokens.superToken, requestIds);
  const after = knowledgeRequestCounts();
  data.knowledgeRequests = {
    retrieve: after.retrieve - before.retrieve,
    health: after.health - before.health,
  };
  return data;
}

async function runConcurrency(tokens, modeData) {
  const names = [`${prefix}-web`, `${prefix}-pb`, `${prefix}-knowledge`, `${prefix}-fake`];
  const samples = [];
  const pbLatency = [];
  const stopSampler = startSampler(names, samples, pbLatency);
  /* 双用户并行（各自 1 槽，应都 200）*/
  const pair = await Promise.all([
    chat({
      base: `http://127.0.0.1:${webPort}`,
      token: tokens.pool[0].token,
      message: "发布笔记最多几张图",
      requestId: `bench-${profileName}-pair-a-${randomBytes(3).toString("hex")}`,
    }),
    chat({
      base: `http://127.0.0.1:${webPort}`,
      token: tokens.pool[1].token,
      message: "工具箱在哪里",
      requestId: `bench-${profileName}-pair-b-${randomBytes(3).toString("hex")}`,
    }),
  ]);
  /* 同一用户并发第二次必须 429（单人 1）*/
  const sameUser = await Promise.all([
    chat({
      base: `http://127.0.0.1:${webPort}`,
      token: tokens.pool[2].token,
      message: "慢速测试 [slow]",
      requestId: `bench-${profileName}-same-1-${randomBytes(3).toString("hex")}`,
      abortAfterMs: 4_000,
    }),
    chat({
      base: `http://127.0.0.1:${webPort}`,
      token: tokens.pool[2].token,
      message: "第二个并发",
      requestId: `bench-${profileName}-same-2-${randomBytes(3).toString("hex")}`,
    }),
  ]);
  stopSampler();
  const statuses = {};
  for (const result of [...pair, ...sameUser]) statuses[result.status] = (statuses[result.status] ?? 0) + 1;
  modeData.concurrency = { pair, sameUser, statuses, samples, pbLatency };
}

async function runFaults(tokens) {
  const faults = raw.faults;
  const base = `http://127.0.0.1:${webPort}`;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /* 槽位释放是异步的：正常 429 不属于故障，等待后重试一次即可区分。 */
  async function chatEventually(options, attempts = 4) {
    let last = null;
    for (let i = 0; i < attempts; i += 1) {
      last = await chat(options);
      if (last.status !== 429) return last;
      await sleep(500);
    }
    return last;
  }
  /* 高频取消：慢首字请求在 250ms 取消，之后正常请求验证槽释放 */
  await sleep(1_500);
  const cancels = [];
  for (let i = 0; i < 3; i += 1) {
    const cancelOptions = {
      base,
      token: tokens.nextToken(),
      message: "慢速测试 [slow]",
      requestId: `bench-${profileName}-cancel-${i}-${randomBytes(3).toString("hex")}`,
      abortAfterMs: 250,
    };
    let cancelled = await chat(cancelOptions);
    if (cancelled.status === 429) {
      await sleep(1_000);
      cancelOptions.requestId = `bench-${profileName}-cancel-${i}-retry-${randomBytes(3).toString("hex")}`;
      cancelled = await chat(cancelOptions);
    }
    cancels.push(cancelled);
    await sleep(600);
  }
  await sleep(1_000);
  const afterCancel = await chatEventually({
    base,
    token: tokens.nextToken(),
    message: "取消后恢复",
    requestId: `bench-${profileName}-after-cancel-${randomBytes(3).toString("hex")}`,
  });
  faults.cancel = { cancels: cancels.map((item) => ({ status: item.status, aborted: item.aborted, totalMs: item.totalMs })), afterCancel };

  /* 知识服务断开：聊天应降级；恢复后重新检索 */
  docker(["stop", `${prefix}-knowledge`], { timeout: 60_000 });
  const downId = `bench-${profileName}-down-${randomBytes(3).toString("hex")}`;
  const down = await chatEventually({
    base,
    token: tokens.nextToken(),
    message: "知识服务断开时提问",
    requestId: downId,
  });
  docker(["start", `${prefix}-knowledge`], { timeout: 60_000 });
  await waitKnowledge(`${prefix}-knowledge`, 120_000);
  await sleep(6_500);
  await sleep(500);
  const recoveredId = `bench-${profileName}-recovered-${randomBytes(3).toString("hex")}`;
  const recovered = await chatEventually({
    base,
    token: tokens.nextToken(),
    message: "知识服务恢复后提问",
    requestId: recoveredId,
  });
  const downMetrics = await metricsRows("http://127.0.0.1:18090", tokens.superToken, [downId, recoveredId]);
  faults.knowledgeDown = {
    down: { status: down.status, totalMs: down.totalMs, text: down.text, metrics: downMetrics[0]?.knowledgeMetrics ?? null },
    recovered: {
      status: recovered.status,
      totalMs: recovered.totalMs,
      text: recovered.text,
      metrics: downMetrics[1]?.knowledgeMetrics ?? null,
    },
  };

  /* 索引版本异常：重启 web 用错误预期，聊天必须降级而不是 500 */
  docker(["rm", "-f", `${prefix}-web`], { timeout: 30_000 });
  startWeb("answer", { LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION: "idx2.wrong.version" });
  await waitWeb();
  const mismatchId = `bench-${profileName}-mismatch-${randomBytes(3).toString("hex")}`;
  const mismatch = await chat({
    base,
    token: tokens.nextToken(),
    message: "索引版本异常时提问",
    requestId: mismatchId,
  });
  const mismatchMetrics = await metricsRows("http://127.0.0.1:18090", tokens.superToken, [mismatchId]);
  faults.indexMismatch = {
    status: mismatch.status,
    totalMs: mismatch.totalMs,
    text: mismatch.text,
    metrics: mismatchMetrics[0]?.knowledgeMetrics ?? null,
  };
}

async function main() {
  ensureImages();
  mkdirSync(outDir, { recursive: true });
  console.log(`[bench] ${profileName} ${profile.label} budget=${sumCpu}cpu/${sumMem}MiB run=${runId}`);
  const tokens = await startStack();
  const resourceNames = [`${prefix}-web`, `${prefix}-pb`, `${prefix}-knowledge`, `${prefix}-fake`];
  try {
    for (const mode of modes) {
      console.log(`[bench] mode=${mode}`);
      raw.modesData[mode] = await runMode(mode, tokens);
    }
    if (modes.includes("answer")) {
      await runConcurrency(tokens, raw.modesData.answer);
      await runFaults(tokens);
    }
  } finally {
    raw.resource.final = sampleResources(resourceNames.filter((name) => run("docker", ["inspect", name]).status === 0));
    raw.resource.containers = {};
    raw.resource.cgroups = {};
    for (const name of containers) {
      const inspect = run("docker", ["inspect", name]);
      if (inspect.status !== 0) continue;
      const info = JSON.parse(inspect.stdout)[0];
      raw.resource.cgroups[name] = cgroupStats(name);
      raw.resource.containers[name] = {
        oomKilled: info.State?.OOMKilled ?? null,
        restartCount: info.RestartCount ?? null,
        exitCode: info.State?.ExitCode ?? null,
        status: info.State?.Status ?? null,
      };
    }
    raw.resource.oomOrRestart = Object.entries(raw.resource.containers)
      .filter(([, info]) => info.oomKilled || (info.restartCount ?? 0) > 0)
      .map(([name]) => name);
    raw.finishedAt = new Date().toISOString();
    const file = path.join(outDir, `p2f-joint-${profileName}-${runId}.json`);
    writeFileSync(file, JSON.stringify(raw, null, 2));
    console.log(`[bench] 原始数据：${file}`);
  }
}

main().catch((error) => {
  console.error(`[bench] FAIL：${String(error?.stack ?? error)}`);
  process.exit(1);
});
