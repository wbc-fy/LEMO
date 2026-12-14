#!/usr/bin/env node
/**
 * 资源水位采样（本机 Docker Desktop；用于 2C2G 验收的同口径复跑）
 *
 * 目的：把「容器化起服务 → 冷启动到可用 → 稳态 RSS/CPU 采样」固化成一条可复制命令，
 * 目标机（2C2G）与开发机用**同一份脚本、同一组阈值**，避免人工敲 `docker stats` 造成
 * 口径漂移（采样间隔、时区、峰值取法都不一样）。
 *
 * 硬约束：
 * - **只读**：只调用 `docker inspect` / `docker stats --no-stream` 与给定的 HTTP 探针；
 *   不重启、不改配置、不写容器。
 * - **采样是观测，不是压测**：脚本不产生业务流量（除非显式给 --probe 周期探活），
 *   结论只能写「本机实测」，不能替代目标机验收。
 * - 冷启动口径固定为「容器 State.StartedAt → 第一次 HTTP 200」，与
 *   docs/audit/2026-12-14-v1-production-checklist.md §2.2 的 `/healthz ≤ 60s` 对表。
 *
 * 用法见 --help。退出码：0 成功；2 参数错误；3 docker/HTTP 调用失败。
 */

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const HELP = `资源水位采样（只读）

用法：
  node scripts/p4-resource-sample.mjs --container <name> [--container <name>...] [选项]

必填：
  --container <name>       要采样的容器名（可重复）。

可选：
  --url <url>              健康探针地址（可重复），冷启动与采样期都会打。
  --duration <sec>         采样总时长，默认 600（10 分钟）。
  --interval <sec>         采样间隔，默认 10。
  --cold-start             先测「容器 StartedAt → 首次 HTTP 200」，再开始稳态采样。
  --out <file>             把完整 JSON 写入文件；默认打印摘要 JSON。
  --json                   打印完整 JSON（含每条样本）。
  -h, --help               显示本帮助。

输出摘要字段：
  containers[].samples      每条 {at, cpuPerc, memUsedMiB, memLimitMiB, memPerc, pids}
  containers[].memory       {peakMiB, avgMiB, limitMiB, samples}
  containers[].cpu          {peakPerc, avgPerc}
  containers[].restarts / oomKilled / startedAt
  coldStart[]               {url, ms, ok, status}
  thresholds                {coldStartMs: 60000, memLimitMiB: <从 inspect 读>, cpuAvgPerc: 70}
`;

function fail(message) {
  console.error(`[p4-resource-sample] ${message}`);
  process.exit(2);
}

function parseArgs(argv) {
  const options = {
    containers: [],
    urls: [],
    duration: 600,
    interval: 10,
    coldStart: false,
    out: "",
    json: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (!value) fail(`${arg} 需要一个值`);
      index += 1;
      return value;
    };
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--cold-start") options.coldStart = true;
    else if (arg === "--container") options.containers.push(next());
    else if (arg === "--url") options.urls.push(next());
    else if (arg === "--duration") options.duration = Number(next());
    else if (arg === "--interval") options.interval = Number(next());
    else if (arg === "--out") options.out = next();
    else fail(`未知参数：${arg}（用 --help 查看用法）`);
  }
  return options;
}

function docker(args) {
  try {
    return execFileSync("docker", args, { encoding: "utf8" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`docker ${args.join(" ")} 失败：${detail}`);
  }
}

function inspect(container) {
  const raw = docker(["inspect", container]);
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`找不到容器 ${container}`);
  const row = rows[0];
  const memoryLimit = row.HostConfig?.Memory ?? 0;
  return {
    name: String(row.Name ?? "").replace(/^\//, ""),
    id: String(row.Id ?? "").slice(0, 12),
    image: String(row.Config?.Image ?? ""),
    startedAt: String(row.State?.StartedAt ?? ""),
    status: String(row.State?.Status ?? ""),
    restarts: Number(row.RestartCount ?? 0),
    oomKilled: Boolean(row.State?.OOMKilled),
    memoryLimitMiB: memoryLimit > 0 ? Math.round(memoryLimit / 1024 / 1024) : null,
    cpus: row.HostConfig?.NanoCpus ? row.HostConfig.NanoCpus / 1e9 : row.HostConfig?.CpuQuota ? null : null,
  };
}

/** mem 形如 "123.4MiB / 512MiB"；统一折算成 MiB。 */
function parseSizeToMiB(text) {
  const match = /([\d.]+)\s*([KMG]i?B)/i.exec(text ?? "");
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(value)) return null;
  if (unit.startsWith("g")) return value * 1024;
  if (unit.startsWith("k")) return value / 1024;
  if (unit.startsWith("b")) return value / 1024 / 1024;
  return value;
}

function sampleStats() {
  const raw = docker(["stats", "--no-stream", "--format", "{{json .}}"]);
  const byName = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    let row;
    try {
      row = JSON.parse(text);
    } catch {
      continue;
    }
    const [used, limit] = String(row.MemUsage ?? "").split("/");
    byName.set(row.Name, {
      at: new Date().toISOString(),
      cpuPerc: Number(String(row.CPUPerc ?? "0").replace("%", "")) || 0,
      memUsedMiB: parseSizeToMiB(used),
      memLimitMiB: parseSizeToMiB(limit),
      memPerc: Number(String(row.MemPerc ?? "0").replace("%", "")) || 0,
      pids: Number(row.PIDs ?? 0),
    });
  }
  return byName;
}

async function probe(url, timeoutMs = 3000) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    return { status: response.status, ok: response.ok };
  } catch (error) {
    return { status: 0, ok: false, error: String(error?.message ?? error) };
  }
}

/** 从容器 StartedAt 起轮询，直到首个 HTTP 200；返回毫秒耗时。 */
async function measureColdStart(container, url) {
  const info = inspect(container);
  const startedMs = Date.parse(info.startedAt);
  const begin = Number.isFinite(startedMs) ? startedMs : Date.now();
  const deadline = Date.now() + 180_000;
  for (;;) {
    const result = await probe(url);
    if (result.ok) {
      return { url, ms: Date.now() - begin, ok: true, status: result.status, containerStartedAt: info.startedAt };
    }
    if (Date.now() > deadline) {
      return { url, ms: null, ok: false, status: result.status, containerStartedAt: info.startedAt };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function summarize(name, samples, info) {
  const mem = samples.map((row) => row.memUsedMiB).filter((value) => typeof value === "number");
  const cpu = samples.map((row) => row.cpuPerc).filter((value) => typeof value === "number");
  const avg = (list) => (list.length === 0 ? null : list.reduce((sum, value) => sum + value, 0) / list.length);
  return {
    name,
    image: info?.image ?? null,
    startedAt: info?.startedAt ?? null,
    restarts: info?.restarts ?? null,
    oomKilled: info?.oomKilled ?? null,
    limitMiB: info?.memoryLimitMiB ?? samples.find((row) => row.memLimitMiB)?.memLimitMiB ?? null,
    memory: {
      peakMiB: mem.length ? Math.max(...mem) : null,
      avgMiB: mem.length ? Number(avg(mem).toFixed(1)) : null,
      samples: mem.length,
    },
    cpu: {
      peakPerc: cpu.length ? Math.max(...cpu) : null,
      avgPerc: cpu.length ? Number(avg(cpu).toFixed(2)) : null,
    },
    pids: samples.length ? Math.max(...samples.map((row) => row.pids ?? 0)) : null,
    samples,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  if (options.containers.length === 0) fail("至少给一个 --container");
  if (!Number.isFinite(options.duration) || options.duration <= 0) fail("--duration 必须是正数秒");
  if (!Number.isFinite(options.interval) || options.interval <= 0) fail("--interval 必须是正数秒");

  const infos = new Map();
  for (const name of options.containers) infos.set(name, inspect(name));

  const coldStart = [];
  if (options.coldStart) {
    if (options.urls.length === 0) fail("--cold-start 需要至少一个 --url");
    for (const url of options.urls) {
      const result = await measureColdStart(options.containers[0], url);
      coldStart.push(result);
      console.log(`冷启动 ${url} → ${result.ok ? `${result.ms}ms` : "未就绪（超时）"}`);
    }
  }

  const buckets = new Map(options.containers.map((name) => [name, []]));
  const startedAt = Date.now();
  const totalSamples = Math.max(1, Math.round(options.duration / options.interval));
  for (let index = 0; index < totalSamples; index += 1) {
    const rollout = sampleStats();
    for (const name of options.containers) {
      const row = rollout.get(name);
      if (row) buckets.get(name).push(row);
    }
    if (options.urls.length > 0) {
      for (const url of options.urls) await probe(url, 3000);
    }
    process.stderr.write(`[p4-resource-sample] ${index + 1}/${totalSamples}\r`);
    if (index < totalSamples - 1) {
      await new Promise((resolve) => setTimeout(resolve, options.interval * 1000));
    }
  }
  process.stderr.write("\n");

  const containers = options.containers.map((name) => summarize(name, buckets.get(name), infos.get(name)));
  const result = {
    schema: "lemo.p4.resource-sample/1",
    environment: {
      note: "本机 Docker Desktop 采样；不等同目标机 2C2G 验收。",
      durationSec: Math.round((Date.now() - startedAt) / 1000),
      intervalSec: options.interval,
      urls: options.urls,
      dockerVersion: docker(["version", "--format", "{{.Server.Version}}"]).trim(),
    },
    coldStart,
    containers,
    thresholds: {
      coldStartMs: 60_000,
      cpuAvgPerc: 70,
      note: "阈值取自 docs/audit/2026-12-14-v1-production-checklist.md §2.2。",
    },
  };

  const text = JSON.stringify(result, null, options.json ? 0 : 2);
  if (options.out) {
    writeFileSync(options.out, `${text}\n`, "utf8");
    console.log(`已写入 ${options.out}`);
  }
  if (!options.out || options.json) {
    console.log(
      JSON.stringify(
        options.json ? result : { coldStart, containers: containers.map(({ samples, ...rest }) => rest), thresholds: result.thresholds },
        null,
        2
      )
    );
  }
}

main().catch((error) => {
  console.error(`[p4-resource-sample] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(3);
});
