#!/usr/bin/env node
/**
 * R-06/R-07 真实 Docker 网络验收（不访问生产、不用生产凭据）。
 *
 * 1) 生产限流配置 + 多用户并发：
 *    - 起临时 PocketBase 容器（本机镜像），写入生产同款 rateLimits；
 *    - 验证游客登录被限流（429），而 Next→PB 的 auth-refresh（已认证、共享容器 IP）
 *      不被误伤；记录接口在并发下不 429。
 * 2) /_/ 真实访问控制：
 *    - Caddy 2.4.6 + 临时 PB 上游，验证非白名单来源 /_/ 与超管认证 API 返回 404，
 *      白名单 CIDR 内返回 200，普通 /api/* 不受影响。
 *
 * 用法：node scripts/verify-security-docker.mjs [--keep]
 * 退出码：0 全绿；1 有断言失败；2 环境不可用。
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const keep = process.argv.includes("--keep");
const PB_IMAGE = process.env.LEMO_PB_TEST_IMAGE || "lemo-pocketbase:latest";
const CADDY_IMAGE = process.env.LEMO_CADDY_IMAGE || "caddy:2.4.6";
const SUPER_EMAIL = "verify@lemo.invalid";
const SUPER_PASS = "verify-pass-123456789";
const results = [];

const run = (args, opts = {}) => spawnSync("docker", args, { encoding: "utf8", timeout: 180000, ...opts });
const ok = (name, detail = "") => results.push({ name, pass: true, detail });
const fail = (name, detail = "") => results.push({ name, pass: false, detail });
const check = (name, cond, detail = "") => (cond ? ok(name, detail) : fail(name, detail));

function dockerOk() {
  const r = run(["version", "--format", "{{.Server.Version}}"]);
  return r.status === 0 && Boolean((r.stdout || "").trim());
}

async function waitHttp(url, tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.status < 500) return true;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function jsonFetch(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function rateLimitScenario() {
  const name = "lemo-verify-rate-" + Date.now();
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "lemo-verify-rate-"));
  const started = run([
    "run", "-d", "--rm", "--name", name,
    "-e", `SUPERUSER_EMAIL=${SUPER_EMAIL}`, "-e", `SUPERUSER_PASSWORD=${SUPER_PASS}`,
    "-p", "18109:8090", "-v", `${dataDir}:/pb/pb_data`, PB_IMAGE,
  ]);
  if (started.status !== 0) {
    fail("限流：启动临时 PB 容器", (started.stderr || "").slice(0, 300));
    return;
  }
  try {
    const base = "http://127.0.0.1:18109";
    check("限流：PB 容器健康", await waitHttp(base + "/api/health"), "");
    const auth = await jsonFetch(base + "/api/collections/_superusers/auth-with-password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: SUPER_EMAIL, password: SUPER_PASS }),
    });
    check("限流：超管登录", auth.status === 200 && Boolean(auth.body?.token), String(auth.status));
    const headers = { Authorization: "Bearer " + auth.body.token, "Content-Type": "application/json" };

    const users = [];
    for (let i = 0; i < 20; i += 1) {
      const handle = `verify_rate_${Date.now()}_${i}`;
      const created = await jsonFetch(base + "/api/collections/users/records", {
        method: "POST", headers,
        body: JSON.stringify({
          email: `${handle}@lemo.invalid`, password: "VerifyPass!234",
          passwordConfirm: "VerifyPass!234", handle, name: handle, verified: true,
        }),
      });
      if (created.status !== 200) throw new Error("create user " + i + " " + created.status);
      /* 本机镜像可能早于 handle 登录迁移；用 email 作为 identity 最稳。 */
      const login = await jsonFetch(base + "/api/collections/users/auth-with-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity: `${handle}@lemo.invalid`, password: "VerifyPass!234" }),
      });
      users.push({ handle, token: login.body?.token });
    }
    check("限流：20 个并发用户登录成功", users.every((u) => Boolean(u.token)), "");

    /* 生产同款：*:auth 只限游客；*:create / /api/ 给正常负载余量。 */
    const patched = await jsonFetch(base + "/api/settings", {
      method: "PATCH", headers,
      body: JSON.stringify({
        rateLimits: {
          enabled: true,
          rules: [
            { label: "*:auth", audience: "@guest", duration: 60, maxRequests: 10 },
            { label: "*:create", audience: "", duration: 60, maxRequests: 600 },
            { label: "/api/", audience: "", duration: 60, maxRequests: 3000 },
          ],
          excludedIPs: [],
        },
      }),
    });
    check("限流：写入生产同款配置", patched.status === 200, String(patched.status));

    /* 共享源 IP：20 个 auth-refresh 并发（模拟 Next→PB）不应被 @guest 规则误伤。 */
    const refreshes = await Promise.all(users.map((u) =>
      jsonFetch(base + "/api/collections/users/auth-refresh", {
        method: "POST", headers: { Authorization: "Bearer " + u.token },
      })
    ));
    const refresh429 = refreshes.filter((r) => r.status === 429).length;
    check("限流：已认证 auth-refresh 并发不被 429", refresh429 === 0, `429=${refresh429}`);

    /* 同一共享 IP 的游客登录爆破必须出现 429。 */
    const guestTries = await Promise.all(Array.from({ length: 30 }, () =>
      jsonFetch(base + "/api/collections/users/auth-with-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity: "nobody@lemo.invalid", password: "wrong-password" }),
      })
    ));
    const guest429 = guestTries.filter((r) => r.status === 429).length;
    check("限流：游客登录爆破出现 429", guest429 > 0, `429=${guest429}/30`);

    /* 已登录用户读记录（/api/ 规则）在并发下不应 429。 */
    const reads = await Promise.all(users.slice(0, 10).map((u) =>
      jsonFetch(base + "/api/collections/posts/records?perPage=1", {
        headers: { Authorization: "Bearer " + u.token },
      })
    ));
    const read429 = reads.filter((r) => r.status === 429).length;
    check("限流：已认证读接口并发不被 429", read429 === 0, `429=${read429}`);
  } finally {
    run(["rm", "-f", name]);
    if (!keep) rmSync(dataDir, { recursive: true, force: true });
  }
}

async function adminAccessScenario() {
  const net = "lemo-verify-net-" + Date.now();
  const pbName = "lemo-verify-pb-" + Date.now();
  const caddyName = "lemo-verify-caddy-" + Date.now();
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "lemo-verify-acc-"));
  let createdNet = false;
  try {
    const n = run(["network", "create", net]);
    createdNet = n.status === 0;
    if (!createdNet) { fail("管理端：创建临时 Docker 网络", (n.stderr || "").slice(0, 200)); return; }

    const pb = run([
      "run", "-d", "--rm", "--name", pbName, "--network", net, "--network-alias", "pocketbase",
      "-e", `SUPERUSER_EMAIL=${SUPER_EMAIL}`, "-e", `SUPERUSER_PASSWORD=${SUPER_PASS}`,
      "-v", `${dataDir}:/pb/pb_data`, PB_IMAGE,
    ]);
    if (pb.status !== 0) { fail("管理端：启动上游 PB", (pb.stderr || "").slice(0, 200)); return; }

    const caddyfile = path.resolve("proxy", "Caddyfile");
    const startCaddy = (allow) => {
      run(["rm", "-f", caddyName]);
      return run([
        "run", "-d", "--rm", "--name", caddyName, "--network", net,
        "-e", "LEMO_DOMAIN=localhost", "-e", "LEMO_API_DOMAIN=api.localhost",
        "-e", `LEMO_ADMIN_ALLOW_IPS=${allow}`,
        "-p", "18443:443",
        "-v", `${caddyfile}:/etc/caddy/Caddyfile:ro`,
        CADDY_IMAGE,
      ]);
    };

    const denied = startCaddy("203.0.113.9");
    if (denied.status !== 0) { fail("管理端：启动 Caddy(deny)", (denied.stderr || "").slice(0, 200)); return; }
    await new Promise((r) => setTimeout(r, 2500));

    /* 从宿主直接 curl（Windows 自带 curl.exe；Linux 用 curl）。-k 只跳过本地自签证书。 */
    const curlBin = process.platform === "win32" ? "curl.exe" : "curl";
    /* /_/ 规则在 api 子域块；必须用 api.localhost 并显式解析到宿主映射端口。 */
    const curl = (pathname, extra = []) => spawnSync(
      curlBin,
      ["-sk", "--max-time", "20", "--resolve", "api.localhost:18443:127.0.0.1",
        "-o", process.platform === "win32" ? "NUL" : "/dev/null", "-w", "%{http_code}",
        ...extra, `https://api.localhost:18443${pathname}`],
      { encoding: "utf8", timeout: 60000 },
    );

    const adminDenied = curl("/_/");
    check("管理端：非白名单 /_/ 被拒（404）", /^404$/m.test(adminDenied.stdout || ""), (adminDenied.stdout || "").trim().slice(0, 80));
    const authDenied = curl("/api/collections/_superusers/auth-with-password", ["-X", "POST", "-H", "Content-Type: application/json", "-d", "{}"]);
    check("管理端：非白名单超管认证 API 被拒（404）", /^404$/m.test(authDenied.stdout || ""), (authDenied.stdout || "").trim().slice(0, 80));
    const apiDenied = curl("/api/health");
    check("管理端：普通 /api/* 不受 /_/ 限制", /"code":200/.test(apiDenied.stdout || "") || /^200$/m.test(apiDenied.stdout || ""), (apiDenied.stdout || "").trim().slice(0, 80));

    const allowed = startCaddy("172.16.0.0/12");
    if (allowed.status !== 0) { fail("管理端：启动 Caddy(allow)", (allowed.stderr || "").slice(0, 200)); return; }
    await new Promise((r) => setTimeout(r, 2500));
    const adminAllowed = curl("/_/");
    check("管理端：白名单 CIDR 内 /_/ 可达（200）", /^200$/m.test(adminAllowed.stdout || ""), (adminAllowed.stdout || "").trim().slice(0, 80));
  } finally {
    run(["rm", "-f", caddyName]);
    run(["rm", "-f", pbName]);
    if (createdNet) run(["network", "rm", net]);
    if (!keep) rmSync(dataDir, { recursive: true, force: true });
  }
}

async function main() {
  if (!dockerOk()) {
    console.error("DOCKER_UNAVAILABLE：需要可用的 Docker daemon");
    process.exit(2);
  }
  await rateLimitScenario();
  await adminAccessScenario();
  console.log("\n── 安全 Docker 验收 ──");
  for (const r of results) console.log(`${r.pass ? "✓" : "✗"} ${r.name}${r.detail ? " — " + r.detail : ""}`);
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n合计 ${results.length} 项，失败 ${failed} 项。`);
  console.log(failed ? "SECURITY_DOCKER_FAIL" : "SECURITY_DOCKER_PASS");
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error("SECURITY_DOCKER_FAIL:", err?.message || err);
  process.exitCode = 1;
});
