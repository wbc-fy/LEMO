import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, makeRouteEvent, MockRecord } from "./_harness";

// 原始钩子 + 实际 SQLite 条件更新。仅模拟 JSVM、时钟和两条内部 HTTP 路由。
const phone = "13800000000";
const body = { password: "fixture-password", smsPhone: phone, smsCode: "123456", turnstileToken: "mock" };
const receipt = "v1." + "x".repeat(80);
const databases: DatabaseSync[] = [];
afterEach(() => { databases.splice(0).forEach(db => db.close()); vi.useRealTimers(); });

function setup(enabled = "1", limit = "100", strict = "0") {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 1, 1, 10));
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  const migration = readFileSync("backend/pb_migrations/1800012400_sms.js", "utf8");
  db.exec(migration.match(/CREATE TABLE lemo_sms [^"]+/)![0]);
  db.exec("CREATE TABLE lemo_patrol_config(id,revision,settings)");
  db.exec("CREATE TABLE rate_counters(id,bucket,windowStart,count,created,updated,UNIQUE(bucket,windowStart));" +
    "CREATE TABLE users(id,smsReceipt); INSERT INTO users VALUES('legacy','')");
  const stmt = (sql: string) => db.prepare(sql.replace(/\{:(\w+)\}/g, ":$1"));
  const member = Object.assign(new MockRecord({ id: "legacy", data: { handle: "player1", tokenKey: "v1", smsReceipt: receipt } }),
    { setPassword: vi.fn(), refreshTokenKey: vi.fn() });
  const app = makeApp({
    byId: (_, id) => id === "legacy" ? member : null,
    byFilter: (coll, _filter, _sort, _limit, _offset, params) =>
      coll === "users" && params?.handle === "player1" ? [member] : [],
    rowsAffected: (sql, args) => Number(stmt(sql).run(args as Record<string, SQLInputValue>).changes),
    queryAll: (sql, args) => stmt(sql).all(args as Record<string, SQLInputValue>),
  });
  app.runInTransaction = fn => {
    db.exec("BEGIN");
    try { fn(app); db.exec("COMMIT"); } catch (err) { db.exec("ROLLBACK"); throw err; }
  };
  const transport = vi.fn(({ url, body }: { url: string; body: string }) => {
    const input = JSON.parse(body);
    if (url === "http://mock/api/turnstile/verify")
      return { statusCode: 200, json: { ok: true, verified: input.token === "mock" } };
    if (url !== "http://mock/api/internal/sms") throw Error("意外请求");
    if (input.action === "match") return { statusCode: 200, json: {
      ok: true, matched: input.receipt === receipt && input.phoneNumber === phone, signName: "恒创联众科技",
    } };
    if (input.action === "send") return { statusCode: 200, json: { ok: true, signName: "恒创联众科技" } };
    return { statusCode: 200, json: { ok: input.verifyCode === "123456", receipt } };
  });
  const opts = { clock: Date, httpSend: transport, env: {
    LEMO_SECURITY_STRICT: strict, LEMO_SMS_ENABLED: enabled, LEMO_INTERNAL_SECRET: "t".repeat(32), TURNSTILE_SECRET: "mock",
    LEMO_VERIFY_URL: "http://mock/api/turnstile/verify", LEMO_SMS_DAILY_LIMIT: limit,
  } };
  const routes = loadHook("sms.pb.js", opts).routes;
  const guard = loadHook("guard.pb.js", opts);
  function route(path: string, fields = {}, id = "", ip = "192.0.2.1") {
    const e = makeRouteEvent({ app, realIP: ip, body: { ...body, ...fields } });
    if (id) e.auth = { id, collection: () => ({ name: "users" }), getString: (k: string) => k === "tokenKey" ? "v1" : "", validatePassword: (v: string) => v === body.password };
    return routes.find(r => r.path.endsWith("/" + path))!.fn(e);
  }
  function register(fields = {}) {
    const record = new MockRecord({ data: { handle: "player1", smsReceipt: "fake" } });
    const { e, nextCount } = makeRecordEvent({ collection: "users", record, app, body: { ...body, ...fields } });
    e.realIP = () => "192.0.2.1";
    handlerOf(guard, "onRecordCreateRequest")(e);
    expect(nextCount()).toBe(1);
    return record.getString("smsReceipt");
  }
  return { route, register, member, app, guard, transport, db };
}

it("默认关闭的发送入口拒绝请求，原注册不强制手机", () => {
  const { route, register, transport } = setup("");
  for (const path of ["send", "request-reset", "reset"]) expect(() => route(path)).toThrow(/尚未配置/);
  expect(register({ smsPhone: "", smsCode: "" })).toBe("");
  expect(transport).toHaveBeenCalledTimes(1); // 原有注册人机验证
});

it("严格模式临时关闭短信，注册保留私人能力但不公开自填资料", () => {
  const {app,guard}=setup("0","100","1");
  const record=new MockRecord({data:{handle:"player1",name:"自填昵称",bio:"自填简介",smsReceipt:"fake"}});
  Object.assign(record,{getUnsavedFiles:()=>[]});
  const {e,nextCount}=makeRecordEvent({collection:"users",record,app,body:{...body,ageBand:"adult",acceptedRevision:"2026-12-26.3"}});
  e.realIP=()=>"192.0.2.1";
  handlerOf(guard,"onRecordCreateRequest")(e);
  expect(nextCount()).toBe(1);
  expect(record.getString("name")).toBe("乐模用户");
  expect(record.getString("bio")).toBe("");
  expect(record.getString("smsReceipt")).toBe("");
});

it("严格模式不能跳过或伪造协议确认版本，不消耗短信与人机校验", () => {
  for (const acceptedRevision of [undefined, "", "旧版", true]) {
    const { app, guard, transport } = setup("1", "100", "1");
    const record = new MockRecord({ data: { handle: "signupcheck" } });
    const { e, nextCount } = makeRecordEvent({
      collection: "users", record, app, body: { ...body, ageBand: "adult", acceptedRevision },
    });
    expect(() => handlerOf(guard, "onRecordCreateRequest")(e)).toThrow(/隐私政策/);
    expect(nextCount()).toBe(0);
    expect(transport).not.toHaveBeenCalled();
  }
});

it("开关开启后未绑定账号不能直接公开昵称或伪造绑定", () => {
  const { app, guard, transport } = setup();
  const record = new MockRecord({ data: { name: "新昵称", smsReceipt: "fake" }, original: { smsReceipt: "" } });
  const ev = makeRecordEvent({ collection: "users", record, auth: authOf(), app });
  Object.assign(record,{collection:()=>({name:"users"})});
  expect(()=>handlerOf(guard, "onRecordUpdateRequest")(ev.e)).toThrow(/绑定手机号/);
  expect(ev.nextCount()).toBe(0);
  expect(record.getString("smsReceipt")).toBe("");
  expect(transport).not.toHaveBeenCalled();
});

it("须通过人机校验，注册仅消费一次，挑战和计数器均不存明文", () => {
  const { route, register, db } = setup();
  expect(() => register()).toThrow(/验证码/);
  expect(() => route("send", { turnstileToken: "bad" })).toThrow(/人机/);
  expect(() => route("send", { smsPhone: "123" })).toThrow(/手机号/);
  route("send");
  for (const table of ["lemo_sms", "rate_counters"]) {
    const saved = JSON.stringify(db.prepare("SELECT * FROM " + table).all());
    expect(saved).not.toContain(phone);
    expect(saved).not.toContain('"123456"');
  }
  expect(() => register({ smsCode: "000000" })).toThrow(/验证码/);
  expect(register()).toBe(receipt);
  expect(() => register()).toThrow(/验证码/);
});

it("绑定必须登录，注册和不同账号不能共用挑战，绑定后不可重放", () => {
  const { route, register, db } = setup();
  expect(() => route("send", { bindAccount: true })).toThrow();
  route("send", { bindAccount: true }, "legacy");
  expect(() => register()).toThrow(/验证码/);
  expect(() => route("bind", {}, "someone")).toThrow(/验证码/);
  expect(() => route("bind", { password: "bad" }, "legacy")).toThrow(/当前密码/);
  expect(route("bind", {}, "legacy")).toEqual({ status: 200, data: { ok: true } });
  expect(db.prepare("SELECT smsReceipt FROM users").get()?.smsReceipt).toBe(receipt);
  expect(() => route("bind", {}, "legacy")).toThrow(/验证码/);
});

it.each([false, true])("发送用途来自受保护的绑定标志，不信任自选模板 %s", binding => {
  const { route, transport } = setup();
  const response = route("send", { bindAccount: binding, purpose: "reset", templateCode: "100003" }, binding ? "legacy" : "");
  expect(response).toEqual({ status: 200, data: { ok: true, signName: "恒创联众科技" } });
  const sent = JSON.parse(transport.mock.calls[1][0].body);
  expect(sent.purpose).toBe(binding ? "bind" : "register");
  expect(sent).not.toHaveProperty("templateCode");
});

it("五次错误或五分钟到期后，即使验证码正确也拒绝", () => {
  const { route, register } = setup();
  route("send");
  for (let i = 0; i < 5; i++) expect(() => register({ smsCode: "000000" })).toThrow(/验证码/);
  expect(() => register()).toThrow(/验证码/);
  vi.setSystemTime(Date.now() + 60000);
  route("send");
  vi.setSystemTime(Date.now() + 300000);
  expect(() => register()).toThrow(/验证码/);
});

it("发送失败也占用额度，但不产生可校验的挑战", () => {
  const { route, register, transport } = setup("1", "2");
  transport.mockImplementationOnce(() => ({ statusCode: 200, json: { ok: true, verified: true } }))
    .mockImplementationOnce(() => { throw Error("模拟离线"); });
  expect(() => route("send")).toThrow(/暂不可用/);
  expect(() => register()).toThrow(/验证码/);
  expect(() => route("send")).toThrow(/过多/);
  route("send", { smsPhone: "13900000000" });
  expect(() => route("send", { smsPhone: "13700000000" })).toThrow(/过多/);
});

it("按号每日五条，跨用途重发使旧挑战失效", () => {
  const { route, register } = setup();
  route("send");
  for (let i = 1; i <= 4; i++) {
    vi.setSystemTime(Date.now() + 60000);
    route("send", { bindAccount: true }, "legacy");
  }
  expect(() => register()).toThrow(/验证码/);
  vi.setSystemTime(Date.now() + 60000);
  expect(() => route("send")).toThrow(/过多/);
});

it("同一 IP 每小时最多十五次，换号不能突破，其他 IP 独立计数", () => {
  const { route } = setup();
  for (let i = 0; i < 15; i++) {
    vi.setSystemTime(Date.now() + 60000);
    route("send", { smsPhone: String(13800000000 + i) });
  }
  const fresh = { smsPhone: "13900000000" };
  expect(() => route("send", fresh)).toThrow(/过多/);
  expect(route("send", fresh, "", "192.0.2.2")).toMatchObject({ status: 200 });
});

const recovery = { handle: "Player1", passwordConfirm: body.password };
it.each(["unknown", "phone", "isAdmin", "isBanned", "official", "unbound"])("找回不披露账号状态且不发送 %s", kind => {
  const { route, member, transport } = setup();
  if (kind === "unbound") member.set("smsReceipt", "");
  if (["isAdmin", "isBanned", "official"].includes(kind)) member.set(kind, true);
  const fields = { handle: kind === "unknown" ? "missing" : "player1", receipt,
    smsPhone: kind === "phone" ? "13900000000" : phone };
  expect(route("request-reset", fields)).toEqual({ status: 200, data: { ok: true, signName: "恒创联众科技" } });
  expect(transport.mock.calls.map(([req]) => JSON.parse(req.body).action)).toEqual([undefined, "match"]);
  expect(() => route("request-reset", fields)).toThrow(/过多/);
  expect(() => route("send", { smsPhone: fields.smsPhone })).toThrow(/过多/);
});

it("找回必须人机验证，按账号限制换号请求，检查限制不能通过换 IP 绕开", () => {
  const { route } = setup();
  expect(() => route("request-reset", { ...recovery, turnstileToken: "" })).toThrow(/人机/);
  for (let i = 0; i < 3; i++) route("request-reset", { ...recovery, smsPhone: String(13900000000 + i) });
  expect(() => route("request-reset", recovery, "", "192.0.2.2")).toThrow(/过多/);
  for (let i = 0; i < 10; i++) expect(() => route("reset", recovery)).toThrow(/验证码/);
  expect(() => route("reset", recovery, "", "192.0.2.2")).toThrow(/过多/);
});

it("找回只接受本用途，成功一次并刷新会话，非法密码不消耗挑战", () => {
  const { route, register, member, transport } = setup();
  route("send");
  expect(() => route("reset", recovery)).toThrow(/验证码/);
  vi.setSystemTime(Date.now() + 60000);
  expect(route("request-reset", recovery)).toEqual({ status: 200, data: { ok: true, signName: "恒创联众科技" } });
  expect(JSON.parse(transport.mock.calls.at(-1)![0].body)).toMatchObject({ action: "send", purpose: "reset", receipt });
  expect(() => register()).toThrow(/验证码/);
  for (const password of ["😀".repeat(4), "中".repeat(25), "        "])
    expect(() => route("reset", { ...recovery, password, passwordConfirm: password })).toThrow(/密码/);
  expect(route("reset", recovery)).toMatchObject({ status: 200 });
  expect(() => route("reset", recovery)).toThrow(/验证码/);
  expect(member.setPassword).toHaveBeenCalledExactlyOnceWith(body.password);
  expect(member.refreshTokenKey).toHaveBeenCalledTimes(1);
});

it.each(["tokenKey", "smsReceipt", "handle", "expiry", "tries"])("旧找回授权不可继续使用 %s", change => {
  const { route, member } = setup();
  route("request-reset", recovery);
  if (change === "expiry") vi.setSystemTime(Date.now() + 300000);
  else if (change === "tries") {
    for (let i = 0; i < 5; i++) expect(() => route("reset", { ...recovery, smsCode: "000000" })).toThrow(/验证码/);
  } else member.set(change, "changed");
  expect(() => route("reset", recovery)).toThrow(/验证码/);
  expect(member.setPassword).not.toHaveBeenCalled();
});
