// 只用随机临时库、合成账号与回环模拟服务。无需外部超管、.env、云端凭据或真实短信。
import assert from "node:assert/strict";
import { spawnTestPocketBase } from "./lib/test-pocketbase.mjs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

const exe = realpathSync(resolve(process.argv[2] || "backend/pocketbase.exe"));
mkdirSync("test-results", { recursive: true });
const temp = realpathSync("test-results");
assert.equal(dirname(temp), realpathSync(process.cwd()), "演练只能使用本工作区的临时目录");
const root = mkdtempSync(join(temp, "lemo-sms-drill-"));
const before = join(root, "before"), upgraded = join(root, "upgraded");
const migration = "1800012400_sms.js";
const hooks = resolve("backend/pb_hooks");
const previousHooks = process.argv[3] ? realpathSync(process.argv[3]) : hooks;
const data = join(root, "data");
const clone = join(root, "clone");
const backup = join(root, "backup");
const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root };
const mockKey = "local-fixture-".repeat(3);
const fixtureEmail = "sms-drill@lemo.invalid";
const password = "offline-fixture-only";
const phone = "13800000000", code = "123456";
const users = "collections/users/records";
const sms = "lemo/sms/";
let child, origin, sends = 0, checks = 0, challenges = 0;
const issued = new Map();
const fakeReceipt = number => "v1." + (number === phone ? "x" : number === "13900000000" ? "y" : "z").repeat(80);
const mock = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const input = JSON.parse(raw);
  let result = { ok: false };
  if (req.headers["x-lemo-internal-key"] === mockKey) {
    if (req.url === "/api/turnstile/verify") {
      challenges++;
      result = { ok: true, verified: input.token === "mock" };
    } else if (req.url === "/api/internal/sms") {
      if (input.action === "match") {
        result = { ok: true, matched: input.receipt === fakeReceipt(input.phoneNumber), signName: "恒创联众科技" };
      } else if (input.action === "send") {
        sends++;
        issued.set(input.phoneNumber, input.outId);
        result = { ok: input.purpose === (sends > 2 ? "reset" : input.phoneNumber === phone ? "register" : "bind"), signName: "恒创联众科技" };
      } else if (input.action === "check") {
        checks++;
        if (input.verifyCode === code && issued.get(input.phoneNumber) === input.outId)
          result = { ok: true, receipt: fakeReceipt(input.phoneNumber) };
      }
    }
  }
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(result));
});

function flags(dir, migrations) {
  assert.ok(dir === data || dir === clone);
  return ["--dir=" + dir, "--hooksDir=" + (migrations === before ? previousHooks : hooks), "--migrationsDir=" + migrations,
    "--publicDir=" + join(root, "public"), "--hooksWatch=false"];
}
function migrate(dir, migrations, ...args) {
  assert.ok(!child);
  const r = spawnSync(exe, ["migrate", ...args, ...flags(dir, migrations)],
    { cwd: root, env, windowsHide: true, input: "y\n", encoding: "utf8", timeout: 90000 });
  if (dir === clone && args[0] === "down") {
    assert.match(r.stdout + r.stderr, /SMS_RECEIPTS_PRESENT/, "含绑定的库应明确拒绝回退");
    return;
  }
  assert.equal(r.status, 0, "迁移失败 " + args.join(" ") + " " + (r.error?.message || r.stderr.slice(-400)));
}
function query(dir, sql) {
  assert.ok(!child);
  const db = new DatabaseSync(join(dir, "data.db"), { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}
function schema(dir, expected) {
  const field = query(dir, "PRAGMA table_info(users)").some(f => f.name === "smsReceipt");
  const table = query(dir, "SELECT name FROM sqlite_master WHERE type='table' AND name='lemo_sms'");
  assert.equal(field, expected, "用户字段");
  assert.equal(table.length, +expected, "挑战表");
}
let installerDetected = false;
async function serve(dir, migrations, enabled) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const addr = "127.0.0.1:" + socket.address().port;
  await new Promise(done => socket.close(done));
  origin = "http://" + addr + "/api/";
  child = spawnTestPocketBase(exe, fixtureEmail, ["--http=" + addr, ...flags(dir, migrations)], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"], env: {
      ...env, LEMO_INTERNAL_SECRET: mockKey, TURNSTILE_SECRET: "mock",
      LEMO_VERIFY_URL: "http://127.0.0.1:" + mock.address().port + "/api/turnstile/verify",
      ...(enabled === undefined ? {} : { LEMO_SMS_ENABLED: enabled }),
    },
  });
  // 出现安装提示即失败。只保留匹配标志，不转发带临时授权的安装链接。
  for (const stream of [child.stdout, child.stderr]) {
    let tail = "";
    stream.on("data", chunk => {
      const line = tail + chunk;
      if (line.includes("/pbinstall/")) installerDetected = true;
      tail = line.slice(-10);
    });
  }
  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    if (await fetch(origin + "health").then(r => r.ok).catch(() => false)) return;
    await sleep(120);
  }
  throw Error("临时 PocketBase 未就绪");
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "close");
    child.kill();
    await exited;
  }
  child = undefined;
}
// 两次请求必须落在同一个 UTC 分钟桶中。给每次请求各留足一个超时周期，
// 避免找回接口的防枚举延时使第二次请求进入下一个合法窗口。
const requestTimeout = 10000;
async function waitForMinuteBudget() {
  const remaining = 60000 - Date.now() % 60000;
  if (remaining <= 2 * requestTimeout) await sleep(remaining + 100);
}
async function api(path, body, token = "", expected = 200, method = body ? "POST" : "GET") {
  const res = await fetch(origin + path, {
    method, redirect: "error", headers: { "Content-Type": "application/json", Authorization: token },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(requestTimeout),
  });
  const result = await res.json();
  assert.equal(res.status, expected, method + " " + path + " HTTP " + res.status +
    " " + (result.message || "") + " " + Object.keys(result.data || {}).join(","));
  return result;
}
function register(handle, fields = {}, expected = 200) {
  return api(users, { handle, name: handle, password, passwordConfirm: password, turnstileToken: "mock", ...fields }, "", expected);
}
const login = handle => api("collections/users/auth-with-password", { identity: handle, password });
const status = token => api(sms + "status", undefined, token);
const send = { smsPhone: phone, turnstileToken: "mock" };
const verify = { smsPhone: phone, smsCode: code };
function journal(owner, token, version, shared, note, expected = 200) {
  const payload = JSON.stringify({
    boxes: {}, plans: {}, goals: {}, favorites: [], tags: {}, art: {}, albums: [], following: [], virtual: [],
    stories: {
      first: { text: shared, images: [], public: !!shared },
      second: { text: note, images: [], public: false },
    },
  });
  return api("lemo/cabinet/journal", { owner, version, payload }, token, expected, "PUT");
}

async function legacyAccess(id, token, phase) {
  const blocked = phase !== "bound" && phase !== "disabled";
  if (blocked) await api(users + "/" + id, { bio: phase, smsReceipt: "forged" }, token, 403, "PATCH");
  const row = await api(users + "/" + id, { ...(!blocked ? { bio: phase } : {}), smsReceipt: "forged" }, token, 200, "PATCH");
  if(!blocked) assert.equal(row.bio, phase);
  assert.ok(!("smsReceipt" in row));
  const path = "collections/posts/records";
  const data = { legacyId: "sms_post_" + phase, authorId: id,
    title: "展柜记录 " + phase, kind: "text", status: "published" };
  if (phase !== "bound" && phase !== "disabled") {
    await api(path, data, token, 403);
    data.status = "draft";
  }
  const post = await api(path, data, token);
  if (data.status === "draft") await api(path + "/" + post.id, { status: "pending" }, token, 403, "PATCH");
  await api("collections/posts/records/" + post.id, { title: "更新记录 " + phase }, token, 200, "PATCH");
  const item = await api("collections/owned_models/records", { legacyId: "sms_item_" + phase,
    ownerId: id, modelName: "演练模型", status: "display" }, token);
  await api("collections/owned_models/records/" + item.id, { modelName: phase }, token, 200, "PATCH");
}

try {
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  mkdirSync(before);
  for (const name of readdirSync("backend/pb_migrations")) {
    if (name.endsWith(".js") && name < migration)
      copyFileSync(join("backend/pb_migrations", name), join(before, name));
  }
  // 两侧都要运行当前社区钩子。仅在临时夹具中前置独立值守迁移，
  // 保持短信迁移为唯一差异，down 1 仍只撤回短信，不改变生产迁移顺序。
  copyFileSync(join("backend/pb_migrations", "1800012700_owned_comments.js"), join(before, "1800012397_comments_fixture.js"));
  copyFileSync(join("backend/pb_migrations", "1800012900_owned_albums.js"), join(before, "1800012398_albums_fixture.js"));
  copyFileSync(join("backend/pb_migrations", "1800013300_patrol.js"), join(before, "1800012399_patrol_fixture.js"));
  copyFileSync(join("backend/pb_migrations", "1800013400_public_review.js"), join(before, "1800012399_public_review_fixture.js"));
  // 展柜公开投影依赖 isPublic，两个演练库都使用当前访问规则，短信迁移仍为唯一差异。
  copyFileSync(join("backend/pb_migrations", "1800013700_personal_privacy.js"), join(before, "1800012399_zprivacy_fixture.js"));
  cpSync(before, upgraded, { recursive: true });
  copyFileSync(join("backend/pb_migrations", migration), join(upgraded, migration));
  migrate(data, before, "up");
  // 仅在本轮新建的临时库预置测试身份，避免 PB 首次安装向系统浏览器派发链接。
  const bootstrap = spawnSync(exe, ["superuser", "upsert", fixtureEmail, randomBytes(32).toString("hex"), ...flags(data, before)],
    { cwd: root, env, windowsHide: true, stdio: "ignore", timeout: 90000 });
  assert.equal(bootstrap.status, 0, "短信演练临时库初始化失败");
  schema(data, false);
  await serve(data, before);
  const old = await register("legacyone");
  const original = await login("legacyone");
  await stop();
  console.log("通过：迁移前旧账号注册和登录");
  migrate(data, upgraded, "up");
  schema(data, true);
  await serve(data, upgraded);
  // 公开故事必须引用确实可见的藏品，避免缺失父记录使手机号门槛测试失去意义。
  await api("collections/owned_models/records", {
    legacyId: "first", ownerId: old.id, modelName: "历史展品", status: "display", isPublic: true,
  }, original.token);
  await journal(old.id, original.token, 0, "历史作品", "私人记录");
  assert.deepEqual(await status(original.token), { enabled: false, bound: false });
  await api(sms + "send", send, "", 503);
  await api(sms + "request-reset", send, "", 503);
  await api(sms + "reset", verify, "", 503);
  await api(sms + "bind", verify, original.token, 503);
  await register("defaultoff", { smsReceipt: "fake" });
  assert.equal(sends + checks, 0);
  await stop();
  console.log("通过：升级后默认关闭，旧会话保留，无短信注册");
  migrate(data, upgraded, "down", "1");
  schema(data, false);
  await serve(data, before);
  assert.equal((await login("legacyone")).record.id, old.id);
  await login("defaultoff");
  await stop();
  migrate(data, upgraded, "up");
  schema(data, true);
  console.log("通过：尚无绑定时 down → up，旧用户及关闭期账号均可登录");
  await serve(data, upgraded, "1");
  const { token } = await login("legacyone");
  await legacyAccess(old.id, token, "unbound");
  await journal(old.id, token, 1, "历史作品", "修改私人记录");
  await journal(old.id, token, 2, "修改公开作品", "", 403);
  await journal(old.id, token, 2, "", "撤下作品");
  await journal(old.id, token, 3, "重新发布", "", 403);
  assert.deepEqual(await status(token), { enabled: true, bound: false });
  await register("missingcode", { smsReceipt: "fake" }, 400);
  await api(sms + "send", { ...send, turnstileToken: "bad" }, "", 400);
  await api(sms + "send", { ...send, bindAccount: true }, "", 401);
  assert.equal(sends, 0);
  await waitForMinuteBudget();
  assert.equal((await api(sms + "send", send)).signName, "恒创联众科技");
  await api(sms + "send", send, "", 429);
  await register("badcode", { ...verify, smsCode: "000000" }, 400);
  const fresh = await register("newmember", { ...verify, isAdmin: true });
  assert.ok(!fresh.isAdmin && !("smsReceipt" in fresh) && !fresh.verified);
  await register("replaycode", verify, 400);
  assert.equal((await status((await login("newmember")).token)).bound, true);
  console.log("通过：开启后老用户资料、草稿与入柜、拦截发布，新注册人机校验、限流、错误码及防重放");
  const binding = { password, smsPhone: "13900000000", smsCode: code };
  assert.equal((await api(sms + "send", { ...send, smsPhone: binding.smsPhone, bindAccount: true }, token)).signName, "恒创联众科技");
  await api(sms + "bind", binding, (await login("defaultoff")).token, 400);
  await register("wrongusage", binding, 400);
  await api(sms + "bind", { ...binding, password: "wrong-password" }, token, 400);
  await api(sms + "bind", binding, token);
  assert.equal((await status(token)).bound, true);
  const edited = await api(users + "/" + old.id, { bio: "bound", smsReceipt: "" }, token, 200, "PATCH");
  assert.ok(!("smsReceipt" in edited) && !edited.verified);
  assert.equal((await status(token)).bound, true);
  await api(sms + "bind", binding, token, 400);
  await api(sms + "send", { ...send, bindAccount: true }, token, 400);
  await legacyAccess(old.id, token, "bound");
  await journal(old.id, token, 3, "重新发布", "");
  const other = await login("defaultoff");
  const interact = "collections/user_interactions/records";
  const target = { ownerId: other.record.id, postId: "sms_post_bound" };
  await api(interact, { ...target, kind: "fav" }, other.token);
  await api(interact, { ...target, kind: "like" }, other.token, 403);
  await api("collections/comments/records", { authorId: other.record.id, postId: target.postId,
    legacyId: "sms_comment", text: "留言" }, other.token, 403);
  await api("lemo/messages/send", { recipientId: old.id, text: "测试" }, other.token, 403);
  assert.equal(sends, 2);
  assert.equal(checks, 3);
  await stop();
  console.log("通过：绑定后原会话发布、未绑定收藏与互动限制、跨账号与跨用途隔离、重复绑定拒绝");
  await serve(data, upgraded, "0");
  await legacyAccess(other.record.id, other.token, "disabled");
  assert.deepEqual(await status(token), { enabled: false, bound: true });
  await register("switchoff");
  assert.equal((await status((await login("defaultoff")).token)).bound, false);
  await api(sms + "send", send, "", 503);
  await stop();
  assert.equal(query(data, "SELECT COUNT(*) n FROM users WHERE smsReceipt<>''")[0].n, 2);
  assert.equal(query(data, "SELECT COUNT(*) n FROM lemo_sms")[0].n, 0);
  console.log("通过：关闭开关后原绑定保留，新注册恢复");
  // 停库后复制整个临时目录（包含 SQLite WAL），不复制任何外部数据。
  cpSync(data, backup, { recursive: true });
  cpSync(backup, clone, { recursive: true });
  migrate(clone, upgraded, "down", "1");
  schema(clone, true);
  await serve(clone, upgraded, "0");
  for (const handle of ["legacyone", "newmember", "defaultoff", "switchoff"]) await login(handle);
  await stop();
  assert.equal(query(clone, "SELECT COUNT(*) n FROM users WHERE smsReceipt<>''")[0].n, 2);
  await serve(clone, upgraded, "1");
  assert.equal((await status((await login("legacyone")).token)).bound, true);
  assert.equal((await status((await login("newmember")).token)).bound, true);
  const unbound = await login("defaultoff");
  assert.equal((await status(unbound.token)).bound, false);
  await legacyAccess(unbound.record.id, unbound.token, "restored");
  assert.equal((await status(unbound.token)).bound, false);
  await stop();
  await serve(data, upgraded, "1");
  assert.equal((await status((await login("legacyone")).token)).bound, true);
  assert.equal((await status((await login("newmember")).token)).bound, true);
  await stop();
  console.log("通过：恢复副本拒绝有损回退，四个账号登录和两条绑定均保留");
  assert.equal(sends, 2);
  assert.equal(checks, 3);
  // 仅清空停机临时副本的限流窗口，模拟下一时段。
  const sim = new DatabaseSync(join(clone, "data.db"));
  sim.exec("DELETE FROM rate_counters WHERE bucket LIKE 'sms:%'");
  sim.close();
  await serve(clone, upgraded, "1");
  const previous = await login("legacyone");
  const request = { ...send, handle: "legacyone", smsPhone: binding.smsPhone };
  const newPass = "offline-new-pass";
  const change = { ...request, smsCode: code, password: newPass, passwordConfirm: newPass };
  const generic = await api(sms + "request-reset", { ...request, smsPhone: "13700000000" });
  assert.equal(sends, 2);
  await waitForMinuteBudget();
  assert.deepEqual(await api(sms + "request-reset", request), generic);
  assert.equal(sends, 3);
  await api(sms + "request-reset", request, "", 429);
  assert.equal(sends, 3, "被限流的请求不能触达模拟供应商");
  await api(sms + "reset", { ...change, handle: "newmember" }, "", 400);
  await api(sms + "reset", { ...change, smsCode: "000000" }, "", 400);
  await api(sms + "reset", { ...change, passwordConfirm: "different" }, "", 400);
  await login("legacyone");
  await api(sms + "reset", change);
  await api(sms + "reset", change, "", 400);
  await api("collections/users/auth-with-password", { identity: "legacyone", password }, "", 400);
  await api("collections/users/auth-refresh", {}, previous.token, 401);
  const updated = await api("collections/users/auth-with-password", { identity: "legacyone", password: newPass });
  assert.equal(updated.record.id, old.id);
  assert.equal((await status(updated.token)).bound, true);
  await login("newmember");
  await stop();
  console.log("通过：找回核对号码、限流、错码与重放、旧密码和旧会话失效、新密码登录");
  console.log({ sends, checks, challenges });
} finally {
  await stop();
  mock.close();
  if (dirname(realpathSync(root)) !== temp || !basename(root).startsWith("lemo-sms-drill-"))
    throw Error("拒绝清理非演练目录");
  await sleep(300);
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  assert.equal(installerDetected, false, "后台演练意外进入安装流程");
}
