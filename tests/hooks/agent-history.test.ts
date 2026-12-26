import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent } from "./_harness";

const cid = "conv00000000001";
const local = { LEMO_INTERNAL_ALLOW_OPEN: "1" };
const actor = (fields = {}, name = "users") =>
  Object.assign(authOf(fields, { id: "alice" }), { collection: () => ({ name }) });

function route(env: Record<string, string>) {
  const handler = loadHook("agent-history.pb.js", { env }).routes.find(
    r => r.method === "POST" && r.path === "/api/lemo/agent/history/delete",
  )!.fn;
  return (options: Parameters<typeof makeRouteEvent>[0]) =>
    handler(makeRouteEvent(options)) as { status: number; data: { ok: boolean } };
}

describe("小乐历史事务删除", () => {
  const invoke = route(local);
  const body = { conversationId: cid, ownerId: "bob" };

  it("拒绝匿名、非 users、封禁和停用，缺失服务端配置时拒绝", () => {
    const app = makeApp();
    expect(invoke({ app, body }).status).toBe(401);
    expect(invoke({ app, body, auth: actor({}, "_superusers") }).status).toBe(401);
    for (const fields of [{ isBanned: true }, { isBanned: true, bannedUntil: "2099-01-01 00:00:00.000Z" }, { servicePaused: true }]) {
      expect(invoke({ app, body, auth: actor(fields) }).status).toBe(403);
    }
    expect(route({})({ app, body, auth: actor() }).status).toBe(503);
    expect(invoke({ app, body: { conversationId: [cid] }, auth: actor() }).status).toBe(400);
    expect(app.queries).toHaveLength(0);
  });

  it("仅用事务连接并在两条语句中绑定登录身份，过期封禁可继续", () => {
    const app = makeApp(), tx = makeApp();
    app.runInTransaction = fn => fn(tx);
    const auth = actor({ isBanned: true, bannedUntil: "2001-01-01 00:00:00.000Z" });
    expect(invoke({ app, body, auth }).status).toBe(200);
    expect(app.queries).toHaveLength(0);
    expect(tx.queries).toEqual([
      { sql: expect.stringMatching(/DELETE FROM agent_messages WHERE conversationId = \{:cid\} AND ownerId = \{:uid\} AND EXISTS/), params: { cid, uid: "alice" } },
      { sql: expect.stringMatching(/DELETE FROM agent_conversations WHERE id = \{:cid\} AND ownerId = \{:uid\}/), params: { cid, uid: "alice" } },
    ]);
  });

  it("区分归属未命中与删除不完整，提交抛错不报告成功", () => {
    const app = makeApp({ rowsAffected: () => 0 });
    expect(invoke({ app, body, auth: actor() }).status).toBe(404);
    const partial = makeApp({ rowsAffected: sql => sql.startsWith("DELETE FROM agent_messages") ? 1 : 0 });
    expect(invoke({ app: partial, body, auth: actor() }).status).toBe(503);
    app.runInTransaction = fn => { fn(makeApp()); throw Error("提交失败"); };
    expect(invoke({ app, body, auth: actor() }).status).toBe(503);
  });
});
