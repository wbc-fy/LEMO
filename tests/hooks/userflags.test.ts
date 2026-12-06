/**
 * userflags.pb.js 契约测试 —— hidden 特权位读通道 + D1 管理员写通道
 * 断言物：读通道本人/管理员口径；写通道游客 401 / 非管理员 403 / 白名单外 400 /
 * 型别不符 400 / 目标不存在 404 / admin 与超管 app.save 直写生效（绕 hidden 剥离）。
 */
import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord, type AppMock } from "./_harness";

const PATH = "/api/lemo/set-user-flag";

function targetRow(flags: Record<string, unknown> = {}): MockRecord {
  return new MockRecord({ id: "u_target", collection: "users", data: { handle: "target", ...flags } });
}

function call(app: AppMock, body: Record<string, unknown>, auth: MockRecord | null) {
  const h = loadHook("userflags.pb.js");
  const route = h.routes.find((r) => r.method === "POST" && r.path === PATH);
  if (!route) throw new Error("set-user-flag 路由未注册");
  return route.fn(makeRouteEvent({ app, auth, body })) as { status: number; data: Record<string, unknown> };
}

function appWith(target: MockRecord | undefined, meAdmin: boolean): AppMock {
  return makeApp({
    byId: (coll, id) => {
      if (coll !== "users") return undefined;
      if (id === "u_target") return target;
      if (id === "u_admin") return new MockRecord({ id: "u_admin", collection: "users", data: { isAdmin: meAdmin } });
      return undefined;
    },
  });
}

describe("注册面", () => {
  it("GET self-flags / GET user-flags / POST set-user-flag 三路径", () => {
    const h = loadHook("userflags.pb.js");
    expect(h.routes.map((r) => [r.method, r.path])).toEqual([
      ["GET", "/api/lemo/self-flags"],
      ["GET", "/api/lemo/user-flags"],
      ["POST", PATH],
    ]);
  });
});

describe("R-05：临时封禁到期 cron", () => {
  it("注册到期清理，过期 isBanned 由 SQL 清掉（unban 触发器负责关闭处罚）", () => {
    const h = loadHook("userflags.pb.js");
    const cron = h.crons.find((c) => c.name === "lemo_ban_sanctions_expire");
    expect(cron).toBeTruthy();
    const app = makeApp();
    h.setApp(app);
    cron!.fn();
    expect(app.queries.some((q) => /UPDATE users SET isBanned = 0, bannedUntil = ''/.test(q.sql))).toBe(true);
  });
});

describe("set-user-flag 准入", () => {
  it("游客 → 401", () => {
    expect(call(appWith(targetRow(), true), { id: "u_target", patch: { isAdmin: true } }, null).status).toBe(401);
  });
  it("非管理员 → 403", () => {
    expect(call(appWith(targetRow(), false), { id: "u_target", patch: { isAdmin: true } }, authOf({}, { id: "u_admin" })).status).toBe(403);
  });
  it("白名单外字段 → 400（handle 等身份字段不可经此通道改）", () => {
    const res = call(appWith(targetRow(), true), { id: "u_target", patch: { handle: "evil" } }, authOf({}, { id: "u_admin" }));
    expect(res.status).toBe(400);
  });
  it("bool 键给字符串 → 400", () => {
    expect(call(appWith(targetRow(), true), { id: "u_target", patch: { isAdmin: "true" } }, authOf({}, { id: "u_admin" })).status).toBe(400);
  });
  it("目标不存在 → 404", () => {
    expect(call(appWith(undefined, true), { id: "ghost", patch: { isAdmin: true } }, authOf({}, { id: "u_admin" })).status).toBe(404);
  });
});

describe("set-user-flag 写入（D1：绕 hidden 剥离）", () => {
  it("admin 指认 isAdmin：app.save 直写 + 回读真值", () => {
    const target = targetRow({ isAdmin: false });
    const app = appWith(target, true);
    const res = call(app, { id: "u_target", patch: { isAdmin: true } }, authOf({}, { id: "u_admin" }));
    expect(res.status).toBe(200);
    expect(res.data.isAdmin).toBe(true);
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].getBool("isAdmin")).toBe(true);
  });
  it("admin 封禁双键：isBanned + bannedUntil 同写", () => {
    const target = targetRow();
    const app = appWith(target, true);
    const res = call(app, { id: "u_target", patch: { isBanned: true, bannedUntil: "2099-12-31 23:59:59" } }, authOf({}, { id: "u_admin" }));
    expect(res.status).toBe(200);
    const userRow = app.saved.find((r) => r.collection === "users");
    expect(userRow?.getBool("isBanned")).toBe(true);
    expect(userRow?.getString("bannedUntil")).toBe("2099-12-31 23:59:59.000Z");
    /* R-05 第二轮：tokenKey 轮换与处罚表写入已移到 users 的 SQLite 触发器，
       路由只保存 users；触发器行为由真实 PB integration 覆盖。 */
    expect(app.saved).toHaveLength(1);
  });
  it("超管亦可走（脚本通道）", () => {
    const app = appWith(targetRow(), false);
    const res = call(app, { id: "u_target", patch: { verified: true } }, authOf({}, { id: "su", superuser: true }));
    expect(res.status).toBe(200);
    expect(app.saved[0].getBool("verified")).toBe(true);
  });
});