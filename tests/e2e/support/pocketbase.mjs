/**
 * 临时 PocketBase：与 tests/pocketbase/instance.mjs 同源的做法，
 * 但这里是独立进程编排（不经 node:test 生命周期），供 Playwright 编排器调用。
 *
 * 不变量：
 *   - 固定 127.0.0.1:18090（避开 :8090），端口先查空闲，被占直接报错退出；
 *   - 每次全新临时目录 + 全量迁移 + 超管 bootstrap，跑完删除；
 *   - TURNSTILE_SECRET 置空 = 注册闸门降级放行（与本地开发同语义），
 *     LEMO_VERIFY_URL 指向本次 Next 端口，避免残留默认 :3000。
 */
import assert from "node:assert/strict";
import { spawnTestPocketBase } from "../../../scripts/lib/test-pocketbase.mjs";
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { artifactsDir, host, pbPort, pbUrl, repoRoot, webUrl } from "./config.mjs";

/** PocketBase 可执行文件：PB_BINARY 优先，否则 backend/ 下按平台取。 */
export function resolvePocketBaseBinary() {
  return process.env.PB_BINARY
    ? resolve(process.env.PB_BINARY)
    : join(repoRoot, "backend", process.platform === "win32" ? "pocketbase.exe" : "pocketbase");
}

/** 让内核分配一个当前空闲端口（关掉监听后返回）。 */
export async function getFreePort() {
  const socket = createServer();
  await new Promise((ready, reject) => {
    socket.once("error", reject);
    socket.listen(0, host, ready);
  });
  const { port } = socket.address();
  await new Promise((closed, reject) => socket.close((error) => (error ? reject(error) : closed())));
  return port;
}

/** 端口必须空闲；被占时只报错提示，不杀任何进程（工作守则红线 7）。 */
export async function assertPortFree(port, label) {
  const socket = createServer();
  await new Promise((ready, reject) => {
    socket.once("error", (error) => reject(new Error(`${label} 端口 ${port} 不可用（可能已有服务在跑）：${error.message}`)));
    socket.listen(port, host, ready);
  });
  await new Promise((closed, reject) => socket.close((error) => (error ? reject(error) : closed())));
}

export async function startPocketBase({ env: baseEnv = process.env } = {}) {
  const backend = join(repoRoot, "backend");
  const version = (await readFile(join(backend, "Dockerfile"), "utf8")).match(/^ARG PB_VERSION=(\S+)/m)?.[1];
  assert.ok(version, "backend/Dockerfile 缺少 PB_VERSION");

  const binary = resolvePocketBaseBinary();
  assert.ok(existsSync(binary), `缺少 PocketBase 可执行文件：${binary}（CI 用 PB_BINARY 指向下载的二进制）`);

  const detected = spawnSync(binary, ["--version"], { windowsHide: true, encoding: "utf8", timeout: 30_000 });
  assert.equal(detected.status, 0, detected.stderr);
  assert.equal(detected.stdout.trim().split(" ").at(-1), version, "PocketBase 版本与 backend/Dockerfile 不一致");

  await assertPortFree(pbPort(), "PocketBase");

  const root = await mkdtemp(join(tmpdir(), "lemo-e2e-pb-"));
  const logPath = join(artifactsDir, "pocketbase.log");
  const logs = createWriteStream(logPath, { flags: "a" });
  /* env 来自编排器的 sanitizeE2EEnv（只回环、无生产凭据）；这里再兜底一次。 */
  const env = {
    ...baseEnv,
    TURNSTILE_SECRET: "",
    NO_COLOR: "1",
    LEMO_INTERNAL_ALLOW_OPEN: "1",
    LEMO_IP_REGION_DIR: join(root, "fixture-regions"),
    LEMO_VERIFY_URL: `${webUrl}/api/turnstile/verify`,
  };
  const paths = [
    "--dir", join(root, "pb_data"),
    "--migrationsDir", join(backend, "pb_migrations"),
    "--hooksDir", join(backend, "pb_hooks"),
    "--hooksWatch=false",
  ];
  const run = (...args) => {
    const result = spawnSync(binary, args, { windowsHide: true, cwd: root, env, encoding: "utf8", timeout: 120_000 });
    if (result.error) throw result.error;
    return result;
  };

  const migration = run("migrate", "up", ...paths);
  assert.equal(migration.status, 0, `临时库迁移失败：\n${migration.stdout}${migration.stderr}`);

  const identity = "e2e-admin@example.invalid";
  const password = randomBytes(18).toString("hex");
  const bootstrap = run("superuser", "upsert", identity, password, ...paths);
  assert.equal(bootstrap.status, 0, `临时超管初始化失败：\n${bootstrap.stdout}${bootstrap.stderr}`);

  const child = spawnTestPocketBase(binary, identity, [`--http=${host}:${pbPort()}`, ...paths], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const capture = (chunk) => {
    const text = String(chunk);
    output = (output + text).slice(-24_000);
    logs.write(text);
  };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  child.on("error", (error) => {
    output += `\n[spawn error] ${error}`;
    logs.write(`\n[spawn error] ${error}\n`);
  });

  const exited = new Promise((done) => child.once("close", done));
  let stopped = false;
  exited.then(() => { stopped = true; });

  const deadline = Date.now() + 30_000;
  let ready = false;
  while (!stopped && Date.now() < deadline) {
    if (output.includes(`Server started at ${pbUrl()}`)) {
      const health = await fetch(`${pbUrl()}/api/health`).catch(() => null);
      if (health?.ok) { ready = true; break; }
    }
    await delay(100);
  }
  if (!ready) {
    child.kill();
    await Promise.race([exited, delay(5_000)]);
    await rm(root, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    throw new Error(`PocketBase 未就绪（${pbUrl()}）\n${output}`);
  }

  async function stop() {
    if (!stopped) {
      child.kill();
      const timer = new AbortController();
      try {
        const gracefully = await Promise.race([
          exited.then(() => true),
          delay(5_000, false, { signal: timer.signal }),
        ]);
        if (!gracefully && !stopped) {
          child.kill("SIGKILL");
          await exited;
        }
      } finally {
        timer.abort();
      }
    }
    await new Promise((done) => logs.end(done));
    await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }

  return { baseUrl: pbUrl(), root, superuser: { identity, password }, stop, logPath };
}
