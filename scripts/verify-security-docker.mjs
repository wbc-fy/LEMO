#!/usr/bin/env node
/**
 * R-06/R-07 真实 Docker 网络验收（不访问生产、不用生产凭据）。
 *
 * 1) 生产限流配置 + 多用户并发：
 *    - 起临时 PocketBase 容器（本机镜像），写入生产同款 rateLimits；
 *    - 验证游客登录被限流（429），而 Next→PB 的 auth-refresh（已认证、共享容器 IP）
 *      不被误伤；记录接口在并发下不 429。
 * 2) /_/ 真实访问控制：
 *    - 与生产相同的 Caddy + 临时 PB 上游，验证非白名单来源 /_/ 与超管认证 API 返回 404，
 *      白名单 CIDR 内返回 200，普通 /api/* 不受影响。
 *
 * 用法：node scripts/verify-security-docker.mjs [--keep]
 * 退出码：0 全绿；1 有断言失败；2 环境不可用。
 */
import { spawn, spawnSync } from "node:child_process";
import { isIP } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const keep = process.argv.includes("--keep");
const SKIP_BUILD = process.argv.includes("--skip-build") || process.env.LEMO_VERIFY_SKIP_BUILD === "1";
const PB_IMAGE = process.env.LEMO_PB_TEST_IMAGE || "lemo-verify-pb:head";
const WEB_IMAGE = process.env.LEMO_WEB_TEST_IMAGE || "lemo-verify-web:head";
const CADDY_IMAGE = process.env.LEMO_CADDY_IMAGE || "caddy:2.11.9";
const SUPER_EMAIL = "verify@lemo.invalid";
const SUPER_PASS = "verify-pass-123456789";
const results = [];

const run = (args, opts = {}) => spawnSync("docker", args, { windowsHide: true, encoding: "utf8", timeout: 180000, ...opts });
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

/** 镜像必须来自当前 HEAD；本地旧镜像不作为安全证据。 */
function buildImages() {
  if (SKIP_BUILD) {
    check("镜像：使用预先构建的 HEAD 镜像（--skip-build）", true, PB_IMAGE + " / " + WEB_IMAGE);
    return;
  }
  const pb = run(["build", "-t", PB_IMAGE, "backend"], { timeout: 900000 });
  check("镜像：从当前 HEAD 构建 PocketBase", pb.status === 0, (pb.stderr || "").slice(-300));
  if (pb.status !== 0) return;
  const web = run([
    "build", "-t", WEB_IMAGE,
    "--build-arg", "NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:18109",
    "--build-arg", "NEXT_PUBLIC_LEMO_BACKEND=pocketbase",
    "--build-arg", "NEXT_PUBLIC_LEMO_DEMO_PASSWORD=",
    ".",
  ], { timeout: 1800000 });
  check("镜像：从当前 HEAD 构建 web", web.status === 0, (web.stderr || "").slice(-300));
}

async function rateLimitScenario() {
  /* R-24：handle 服务端限制 3-20 位小写字母/数字/下划线且唯一 → 时间戳后 10 位 + 序号。 */
  const tail = String(Date.now()).slice(-10);
  const name = "lemo-verify-rate-" + Date.now();
  const webName = "lemo-verify-web-" + Date.now();
  const net = "lemo-verify-rate-net-" + Date.now();
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "lemo-verify-rate-"));
  let netCreated = false;
  try {
    netCreated = run(["network", "create", net]).status === 0;
    if (!netCreated) { fail("限流：创建临时 Docker 网络", ""); return; }
    /* 端口只绑回环，避免测试实例暴露到局域网。 */
    const started = run([
      "run", "-d", "--rm", "--name", name, "--network", net, "--network-alias", "pocketbase",
      "-e", `SUPERUSER_EMAIL=${SUPER_EMAIL}`, "-e", `SUPERUSER_PASSWORD=${SUPER_PASS}`,
      "-p", "127.0.0.1:18109:8090", "-v", `${dataDir}:/pb/pb_data`, PB_IMAGE,
    ]);
    if (started.status !== 0) {
      fail("限流：启动临时 PB 容器", (started.stderr || "").slice(0, 300));
      return;
    }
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
      /* R-24：handle 服务端限制 3-20 位小写字母/数字/下划线，且唯一 → 用短哈希。 */
      const handle = `vr${tail}${i}`;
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
      users.push({ handle, uid: created.body?.id, token: login.body?.token });
    }
    check("限流：20 个并发用户登录成功", users.every((u) => Boolean(u.token) && Boolean(u.uid)), "");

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
    const refreshOk = refreshes.filter((r, i) =>
      r.status === 200 && r.body?.record?.id === users[i].uid && typeof r.body?.token === "string"
    ).length;
    check("限流：auth-refresh 全部 200 且身份正确", refresh429 === 0 && refreshOk === users.length,
      `200/identity=${refreshOk}/${users.length} 429=${refresh429}`);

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
    const readOk = reads.filter((r) => r.status === 200 && Array.isArray(r.body?.items)).length;
    check("限流：已认证读接口全部 200", read429 === 0 && readOk === reads.length,
      `200=${readOk}/${reads.length} 429=${read429}`);

    /* 真实 Next→PB 链路：web 镜像必须来自当前 HEAD；由 Next 路由代用户 token
       调 PB auth-refresh，验证共享 IP 限流配置下链路仍 200 且身份正确。 */
    const web = run([
      "run", "-d", "--rm", "--name", webName, "--network", net,
      "-e", "LEMO_PB_SERVER_URL=http://pocketbase:8090",
      "-e", "LEMO_SECURITY_STRICT=1",
      "-e", "TURNSTILE_SECRET=verify-turnstile-secret",
      "-p", "127.0.0.1:13001:3000", WEB_IMAGE,
    ]);
    if (web.status !== 0) {
      fail("Next→PB：启动当前 HEAD web 容器", (web.stderr || "").slice(0, 300));
    } else {
      check("Next→PB：web 健康", await waitHttp("http://127.0.0.1:13001/login"), "");
      const chain = await Promise.all(users.slice(0, 10).map((u) =>
        jsonFetch("http://127.0.0.1:13001/api/agent/state", {
          headers: { Authorization: "Bearer " + u.token },
        })
      ));
      const chainOk = chain.filter((r) => r.status === 200 && r.body?.ok === true).length;
      check("Next→PB：认证链路全部 200 且身份可用", chainOk === 10,
        `200=${chainOk}/${chain.length} statuses=${chain.map((r) => r.status).join(",")}`);
    }
  } finally {
    run(["rm", "-f", webName]);
    run(["rm", "-f", name]);
    if (netCreated) run(["network", "rm", net]);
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
      "-e", "LEMO_SECURITY_STRICT=1", "-e", "LOGS_MAX_DAYS=180",
      "-e", "TURNSTILE_SECRET=verify-fixture-only",
      "-p", "127.0.0.1:18111:8090",
      "-v", `${dataDir}:/pb/pb_data`, PB_IMAGE,
    ]);
    if (pb.status !== 0) { fail("管理端：启动上游 PB", (pb.stderr || "").slice(0, 200)); return; }
    check("管理端：上游 PB 健康", await waitHttp("http://127.0.0.1:18111/api/health"), "");

    const base = "http://127.0.0.1:18111";
    const auth = await jsonFetch(base + "/api/collections/_superusers/auth-with-password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: SUPER_EMAIL, password: SUPER_PASS }),
    });
    // HTTP 健康先于 setup。只读取临时库设置做断言，不打印响应。
    let ready = false;
    for (let attempt = 0; attempt < 30 && !ready; attempt++) {
      const res = await jsonFetch(base + "/api/settings", { headers: { Authorization: auth.body?.token } });
      const logs = res.body?.logs;
      ready = logs?.maxDays === 200 && logs.logIP && logs.logAuthId && logs.minLevel <= 0;
      if (!ready) await new Promise((r) => setTimeout(r, 500));
    }
    check("严格模式：旧 180 天升级为 200 天并记录 IP、身份", ready);
    const caddyfile = path.resolve("proxy");
    const startCaddy = (allow) => {
      run(["rm", "-f", caddyName]);
      return run([
        "run", "-d", "--rm", "--name", caddyName, "--network", net,
        "-e", "LEMO_DOMAIN=localhost", "-e", "LEMO_API_DOMAIN=api.localhost",
        "-e", `LEMO_ADMIN_ALLOW_IPS=${allow}`,
        "-p", "127.0.0.1:18443:443",
        "-v", `${caddyfile}:/etc/caddy:ro`,
        "--tmpfs", "/var/log/caddy:size=3g", CADDY_IMAGE, "sh", "/etc/caddy/start.sh",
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
      { windowsHide: true, encoding: "utf8", timeout: 60000 },
    );

    const audit = run(["exec", caddyName, "sh", "/etc/caddy/check.sh"]);
    check("反代：双站留存、脱敏和容量检查", audit.status === 0, String(audit.status));
    const adminDenied = curl("/_/");
    for (const suffix of ["", "/"]) {
      const internal = curl("/api/lemo/internal/green" + suffix, ["-X", "POST", "-H", "X-Lemo-Green: synthetic"]);
      check("机审接口在公网反代拒绝 " + suffix, internal.status === 0 && internal.stdout === "403");
    }
    for (const [method, path] of [["POST", "photos"], ["POST", "photos/"], ["GET", "read/test"]]) {
      const probe = curl("/api/lemo/cabinet/" + path, ["-X", method, "-D", "-"]);
      check(`照片网关：${method} ${path} 在反代前拒绝`,
        probe.status === 0 && /^403$/m.test(probe.stdout) && /^x-photo-gateway: denied\r?$/im.test(probe.stdout));
    }
    check("管理端：非白名单 /_/ 被拒（404）", /^404$/m.test(adminDenied.stdout || ""), (adminDenied.stdout || "").trim().slice(0, 80));
    const authDenied = curl("/api/collections/_superusers/auth-with-password", ["-X", "POST", "-H", "Content-Type: application/json", "-d", "{}"]);
    check("管理端：非白名单超管认证 API 被拒（404）", /^404$/m.test(authDenied.stdout || ""), (authDenied.stdout || "").trim().slice(0, 80));
    const apiDenied = curl("/api/health");
    check("管理端：普通 /api/* 不受 /_/ 限制", /"code":200/.test(apiDenied.stdout || "") || /^200$/m.test(apiDenied.stdout || ""), (apiDenied.stdout || "").trim().slice(0, 80));

    // 用唯一的无敏感信息标记确认写入，避免“空文件里没有凭据”误判通过。
    const marker = "probe" + Date.now();
    const probe = curl("/api/health?audit=" + marker, ["-H", "Authorization: Bearer synthetic-" + marker,
      "-H", "X-Lemo-Green: synthetic-" + marker, "-H", "Cookie: test=synthetic-" + marker, "-H", "X-Lemo-Internal-Key: synthetic-" + marker]);
    const file = "/var/log/caddy/access-api.log";
    const has = (word) => run(["exec", caddyName, "grep", "-Fq", word, file]).status;
    check("访问日志：真实写入且测试凭据未落盘", probe.stdout === "200" && has(marker) === 0 && has("synthetic-" + marker) === 1);
    const marked = run(["exec", caddyName, "grep", "-F", marker, file]);
    const logged = JSON.parse(marked.stdout.trim().split("\n").at(-1) || "{}");
    check("访问日志：目标网关地址与端口为实际接收端点",
      isIP(logged.destination_ip || "") > 0 && String(logged.destination_port) === "443");
    run(["exec", caddyName, "rm", "-f", "/tmp/lemo-caddy.sha256"]);
    const stale = run(["exec", caddyName, "sh", "/etc/caddy/check.sh"]);
    check("反代：缺少启动配置指纹时拒绝通过", stale.status === 1 && stale.stderr.includes("config-drift"));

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
  buildImages();
  if (results.some((r) => !r.pass)) {
    console.log("\n── 安全 Docker 验收 ──");
    for (const r of results) console.log(`${r.pass ? "✓" : "✗"} ${r.name}${r.detail ? " — " + r.detail : ""}`);
    console.error("镜像构建失败，后续场景不执行");
    process.exitCode = 1;
    return;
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
