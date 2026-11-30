#!/usr/bin/env node
/**
 * LEMO backend-lab 对照组：通过 PocketBase **管理 API** 幂等创建 20 个压测账号。
 *
 * 用法：node fixtures/pb-load-users.mjs [baseUrl] [email] [password]
 * 默认：http://127.0.0.1:18190  lab@lemo.local  labadmin12345
 *
 * 前置：PocketBase 在线（compose 起 pocketbase 后），且超管账号为参数给定者。
 * 行为（全部幂等）：
 *   1. 超管 auth-with-password 拿 token；
 *   2. 逐个 labload01..labload20：已存在则 PATCH（verified=true + 重设密码，保证可登录），
 *      不存在则 POST 创建；最后逐个用 users/auth-with-password 实测登录，
 *      打印 20 个 token 长度（**不打印 token 本体**）。
 * 失败（不可达/超管登录失败/任一账号创建或登录失败）→ exit 1。
 */
const DEFAULT_BASE = "http://127.0.0.1:18190";
const DEFAULT_ADMIN_EMAIL = "lab@lemo.local";
const DEFAULT_ADMIN_PASSWORD = "labadmin12345";
const USER_PASSWORD = "labpass12345";
const COUNT = 20;
const REQ_TIMEOUT_MS = 15000;

const baseUrl = (process.argv[2] || DEFAULT_BASE).replace(/\/+$/, "");
const adminEmail = process.argv[3] || DEFAULT_ADMIN_EMAIL;
const adminPassword = process.argv[4] || DEFAULT_ADMIN_PASSWORD;

if (process.argv.includes("-h") || process.argv.includes("--help")) {
  console.log(
    "用法: node fixtures/pb-load-users.mjs [baseUrl] [email] [password]\n" +
      `  默认: ${DEFAULT_BASE}  ${DEFAULT_ADMIN_EMAIL}  ${DEFAULT_ADMIN_PASSWORD}\n` +
      `  创建 ${COUNT} 个账号：labload01..${COUNT}（handle=labloadNN, email=labloadNN@lab.local, 密码=${USER_PASSWORD}）`
  );
  process.exit(0);
}

const fail = (msg) => {
  throw new Error(msg);
};

/** 调 API：统一 JSON 解析 + 超时；返回 {ok,status,data} */
async function api(pathname, { method = "GET", token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = token;
  let res;
  try {
    res = await fetch(baseUrl + pathname, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
    });
  } catch (err) {
    fail(`请求失败 ${method} ${baseUrl}${pathname}: ${err && err.message ? err.message : err}`);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

function pbError(res) {
  const d = res && res.data;
  if (d && typeof d === "object") {
    const parts = [];
    if (d.message) parts.push(d.message);
    if (d.data && typeof d.data === "object") {
      for (const [k, v] of Object.entries(d.data)) {
        if (v && typeof v === "object" && v.message) parts.push(`${k}: ${v.message}`);
      }
    }
    return parts.length ? parts.join("; ") : JSON.stringify(d).slice(0, 300);
  }
  return String(d).slice(0, 300);
}

function userDef(i) {
  const nn = String(i).padStart(2, "0");
  return {
    handle: "labload" + nn,
    email: `labload${nn}@lab.local`,
    name: `实验压测${nn}`,
    password: USER_PASSWORD,
  };
}

const userPath = (id = "") => `/api/collections/users/records${id ? "/" + id : ""}`;
const userFilter = (def) =>
  `/api/collections/users/records?perPage=1&skipTotal=1&filter=` +
  encodeURIComponent(`email="${def.email}" || handle="${def.handle}"`);

async function findExisting(def, adminToken) {
  const res = await api(userFilter(def), { token: adminToken });
  if (!res.ok) fail(`查询账号 ${def.handle} 失败: ${pbError(res)}`);
  const items = res.data && Array.isArray(res.data.items) ? res.data.items : [];
  return items[0] || null;
}

async function upsertUser(def, adminToken) {
  const existing = await findExisting(def, adminToken);
  const body = {
    verified: true, // 邮箱验证位（PB authRule 依赖）
    name: def.name,
    handle: def.handle,
    password: def.password,
    passwordConfirm: def.password,
  };
  if (existing) {
    const upd = await api(userPath(existing.id), { method: "PATCH", token: adminToken, body });
    if (!upd.ok) fail(`更新账号 ${def.handle} 失败: ${pbError(upd)}`);
    return { id: existing.id, action: "updated" };
  }
  const create = await api(userPath(), {
    method: "POST",
    token: adminToken,
    body: { email: def.email, ...body },
  });
  if (create.ok) return { id: create.data.id, action: "created" };
  // 并发/遗留唯一约束冲突 → 重查一次走 PATCH（幂等兜底）
  const again = await findExisting(def, adminToken);
  if (!again) fail(`创建账号 ${def.handle} 失败: ${pbError(create)}`);
  const upd = await api(userPath(again.id), { method: "PATCH", token: adminToken, body });
  if (!upd.ok) fail(`创建冲突后更新账号 ${def.handle} 失败: ${pbError(upd)}`);
  return { id: again.id, action: "updated" };
}

async function main() {
  console.log(`▸ 目标 PocketBase: ${baseUrl}（超管 ${adminEmail}）`);
  const health = await api("/api/health");
  if (!health.ok) fail(`PocketBase 不可达或健康检查失败（${baseUrl}）: ${pbError(health)}`);

  // 1) 超管登录（PB v0.40 superusers 集合；旧版 admins 端点回退）
  let auth = await api("/api/collections/_superusers/auth-with-password", {
    method: "POST",
    body: { identity: adminEmail, password: adminPassword },
  });
  if (!auth.ok && auth.status === 404) {
    auth = await api("/api/admins/auth-with-password", {
      method: "POST",
      body: { identity: adminEmail, password: adminPassword },
    });
  }
  if (!auth.ok) fail(`超管登录失败: ${pbError(auth)}`);
  const adminToken = auth.data && auth.data.token;
  if (!adminToken) fail("超管登录响应缺少 token");
  console.log(`✓ 超管登录成功（admin token 长度 ${adminToken.length}）`);

  // 2) 幂等创建/修正 20 个账号
  console.log(`▸ 幂等创建 labload01..labload${COUNT} …`);
  for (let i = 1; i <= COUNT; i++) {
    const def = userDef(i);
    const r = await upsertUser(def, adminToken);
    console.log(`  ✓ ${def.handle} ${r.action === "created" ? "创建" : "更新"}（${def.email}）`);
  }

  // 3) 逐个实测登录，只打印 token 长度
  console.log("▸ 逐个 auth-with-password 验证 …");
  const failures = [];
  for (let i = 1; i <= COUNT; i++) {
    const def = userDef(i);
    const login = await api("/api/collections/users/auth-with-password", {
      method: "POST",
      body: { identity: def.email, password: def.password },
    });
    if (!login.ok || !login.data || typeof login.data.token !== "string") {
      failures.push(`${def.handle}: ${pbError(login)}`);
      continue;
    }
    console.log(`  ✓ ${def.handle} 登录 OK  token_len=${login.data.token.length}`);
  }
  if (failures.length > 0) {
    fail(`有 ${failures.length}/${COUNT} 个账号登录失败:\n  ` + failures.join("\n  "));
  }
  console.log(`✓ PB 压测账号就绪：${COUNT}/${COUNT} 可登录（密码 ${USER_PASSWORD}，token 本体未打印）`);
}

main().catch((err) => {
  console.error(`✗ 失败: ${err && err.message ? err.message : err}`);
  process.exit(1);
});
