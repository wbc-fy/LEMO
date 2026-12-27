import assert from "node:assert/strict";
import { spawnTestPocketBase } from "../../scripts/lib/test-pocketbase.mjs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../../backend/", import.meta.url));
const host = "127.0.0.1";

async function freePort() {
  const socket = createServer();
  await new Promise((ready, reject) => {
    socket.once("error", reject);
    socket.listen(0, host, ready);
  });
  const { port } = socket.address();
  await new Promise((closed, reject) => socket.close((err) => err ? reject(err) : closed()));
  return port;
}

/** 启动一个真实 PB 实例。extraEnv 覆盖进程 env（透传给子进程；用于内部凭证等信任边界用例）。 */
export async function startPocketBase(test, extraEnv = {}, { baseEnv = process.env, onOutput } = {}) {
  const version = (await readFile(join(backend, "Dockerfile"), "utf8")).match(/^ARG PB_VERSION=(\S+)/m)?.[1];
  assert.ok(version, "Dockerfile 缺少 PB_VERSION");
  const binary = process.env.PB_BINARY
    ? resolve(process.env.PB_BINARY)
    : join(backend, process.platform === "win32" ? "pocketbase.exe" : "pocketbase");
  assert.ok(existsSync(binary), `请用 PB_BINARY 指向 PocketBase ${version} 可执行文件`);

  const root = await mkdtemp(join(tmpdir(), "lemo-pocketbase-test-"));
  let server;
  let exited;
  let output = "";
  const interrupt = () => server?.kill();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  test.after(async () => {
    try {
      if (server) {
        server.kill();
        const timeout = new AbortController();
        try {
          const stopped = await Promise.race([
            exited.then(() => true),
            delay(3_000, false, { signal: timeout.signal }),
          ]);
          if (!stopped) {
            server.kill("SIGKILL");
            await exited;
          }
        } finally {
          timeout.abort();
        }
      }
    } finally {
      process.removeListener("SIGINT", interrupt);
      process.removeListener("SIGTERM", interrupt);
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  /* 测试实例默认放开业务限流阈值：本文件里的用例测的是行为正确性，不是频控；
     限流本身由 tests/pocketbase/limits.integration.mjs 用生产默认值单独验证。 */
  const env = {
    ...baseEnv,
    TURNSTILE_SECRET: "",
    NO_COLOR: "1",
    LEMO_INTERNAL_ALLOW_OPEN: "1",
    LEMO_LIMIT_COMMENT_PER_MIN: "10000",
    LEMO_LIMIT_COMMENT_TARGET_PER_HOUR: "10000",
    LEMO_LIMIT_DM_PER_MIN: "10000",
    LEMO_LIMIT_DM_PEER_PER_HOUR: "10000",
    LEMO_LIMIT_FOLLOW_PER_HOUR: "10000",
    LEMO_LIMIT_FOLLOW_TARGET_PER_HOUR: "10000",
    LEMO_LIMIT_REPORT_PER_DAY: "10000",
    LEMO_LIMIT_REPORT_TARGET_PER_DAY: "10000",
    /* 固定窗口不缩放（继承外部 shell 的同名 env 会让其它用例的时间语义漂移） */
    LEMO_LIMIT_WINDOW_SCALE: "",
    ...extraEnv,
  };
  const run = (...args) => {
    // Windows 全库迁移在磁盘繁忙时会超过 30 秒。只放宽初始化等待，业务请求与测试总时限不变。
    const timeout = process.platform === "win32" && args[0] === "migrate" ? 120_000 : 30_000;
    const result = spawnSync(binary, args, { windowsHide: true, cwd: root, env, encoding: "utf8", timeout });
    if (result.error) throw result.error;
    return result;
  };
  const detected = run("--version");
  assert.equal(detected.status, 0, detected.stderr);
  assert.equal(detected.stdout.trim().split(" ").at(-1), version);

  const paths = [
    "--dir", join(root, "pb_data"),
    "--migrationsDir", join(backend, "pb_migrations"),
    "--hooksDir", join(backend, "pb_hooks"),
    "--hooksWatch=false",
  ];
  const migration = run("migrate", "up", ...paths);
  assert.equal(migration.status, 0, migration.stdout + migration.stderr);
  const identity = "integration@example.invalid";
  const password = randomBytes(18).toString("hex");
  const bootstrap = run("superuser", "upsert", identity, password, ...paths);
  assert.equal(bootstrap.status, 0, "临时超管初始化失败");

  const port = await freePort();
  const baseUrl = `http://${host}:${port}`;
  server = spawnTestPocketBase(binary, identity, [`--http=${host}:${port}`, ...paths], {
    cwd: root, env, stdio: ["ignore", "pipe", "pipe"],
  });
  let stopped = false;
  exited = new Promise((done) => {
    server.once("close", () => { stopped = true; done(); });
  });
  server.on("error", (error) => { output += `\n${error}`; });
  function capture(chunk) {
    output = (output + chunk).slice(-24_000);
    onOutput?.(chunk);
  }
  server.stdout.on("data", capture);
  server.stderr.on("data", capture);
  test.after(() => {
    if (!test.passed) test.diagnostic(output);
  });

  const api = makeClient(baseUrl);
  const deadline = Date.now() + (process.platform === "win32" ? 60_000 : 15_000);
  let ready = false;
  while (!stopped && Date.now() < deadline) {
    // 先确认本进程启动，再探测健康，避免误用恰好抢占端口的进程。
    if (output.includes(`Server started at ${baseUrl}`)) {
      const health = await api.request("GET", "/api/health").catch(() => null);
      if (health?.status === 200) {
        ready = true;
        break;
      }
    }
    await delay(100);
  }
  assert.ok(ready, `PocketBase 未就绪\n${output}`);
  return {
    api,
    version,
    baseUrl,
    /* R-11 对账/孤儿用例需要直接读写临时实例的 storage 目录（只碰临时目录） */
    dataDir: join(root, "pb_data"),
    superuser: await api.signIn("_superusers", identity, password),
    /* 供"真实 Pb 客户端"用例登录（不涉及生产凭据） */
    superuserCredentials: { identity, password },
    /* 排障用：返回本次临时实例的 stdout/stderr 尾部 */
    logs: () => output,
  };
}

function checked({ status, body, label }, expected = 200) {
  assert.equal(status, expected, `${label}: ${JSON.stringify(body)}`);
  return body;
}

function makeClient(baseUrl, token = "") {
  const records = (collection, id = "") =>
    `/api/collections/${encodeURIComponent(collection)}/records${id ? "/" + encodeURIComponent(id) : ""}`;
  async function request(method, path, data) {
    const headers = {};
    if (token) headers.Authorization = token;
    const multipart = data instanceof FormData;
    if (data !== undefined && !multipart) headers["Content-Type"] = "application/json";
    const response = await fetch(baseUrl + path, {
      method, headers, body: multipart ? data : JSON.stringify(data), signal: AbortSignal.timeout(5_000),
    });
    const body = response.status === 204 ? undefined : await response.json();
    return { status: response.status, body, label: `${method} ${path}` };
  }
  return {
    request,
    async signIn(collection, identity, password) {
      const result = checked(await request("POST", `/api/collections/${collection}/auth-with-password`, { identity, password }));
      assert.ok(result.token, "PocketBase 登录未返回 token");
      return { ...makeClient(baseUrl, result.token), user: result.record, token: result.token };
    },
    create: async (collection, data) => checked(await request("POST", records(collection), data)),
    tryCreate: (collection, data) => request("POST", records(collection), data),
    update: async (collection, id, data) => checked(await request("PATCH", records(collection, id), data)),
    tryUpdate: (collection, id, data) => request("PATCH", records(collection, id), data),
    get: async (collection, id) => checked(await request("GET", records(collection, id))),
    tryGet: (collection, id) => request("GET", records(collection, id)),
    remove: async (collection, id) => checked(await request("DELETE", records(collection, id)), 204),
    tryRemove: (collection, id) => request("DELETE", records(collection, id)),
    async list(collection, filter) {
      const query = new URLSearchParams({ filter, perPage: "100" });
      const result = checked(await request("GET", `${records(collection)}?${query}`));
      assert.equal(result.totalPages <= 1, true, `${collection} 集成夹具超过单页`);
      return result.items;
    },
  };
}
