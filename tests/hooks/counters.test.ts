/**
 * counters.pb.js 契约测试 —— 浏览计数路由（P0-3 原子化语义）
 * 断言物：缺参 400 / 未知帖 404、去重行+自增同事务、UNIQUE 冲突=deduped
 * 且事务早退不加计数（原子性关键分支）、cron 清理窗口。
 */
import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord, type AppMock } from "./_harness";

function postRow(views: number): MockRecord {
  return new MockRecord({ id: "post_row", data: { legacyId: "p1", views } });
}

function viewRoute(app: AppMock, body: Record<string, unknown>, auth: MockRecord | null = authOf({}, { id: "u_viewer" })) {
  const h = loadHook("counters.pb.js");
  const route = h.routes.find((r) => r.path === "/api/lemo/posts/view");
  if (!route) throw new Error("view 路由未注册");
  return route.fn(makeRouteEvent({ app, auth, body })) as { status: number; data: Record<string, unknown> };
}

describe("注册面", () => {
  it("POST /api/lemo/posts/view + cron post_views_cleanup(17 19 UTC = 03:17 北京)", () => {
    const h = loadHook("counters.pb.js");
    expect(h.routes.map((r) => [r.method, r.path])).toEqual([["POST", "/api/lemo/posts/view"]]);
    expect(h.crons.map((c) => [c.name, c.expr])).toEqual([["post_views_cleanup", "17 19 * * *"]]);
  });
});

describe("view 路由", () => {
  it("缺 legacyId → 400", () => {
    const res = viewRoute(makeApp(), {});
    expect(res.status).toBe(400);
    expect(res.data.error).toContain("legacyId");
  });

  it("未知 legacyId → 404", () => {
    const res = viewRoute(makeApp(), { legacyId: "ghost" });
    expect(res.status).toBe(404);
  });

  it("首访：去重行 + 原子自增同事务，返回自增后真值", () => {
    const post = postRow(5);
    const app = makeApp({
      findFirst: (coll) => (coll === "posts" ? post : undefined),
      byId: (coll, id) => (coll === "posts" && id === "post_row" ? postRow(6) : undefined),
    });
    const res = viewRoute(app, { legacyId: "p1" });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true, views: 6 }); // 回读真值，不是自增前快照
    expect(app.saved).toHaveLength(1); // 去重行
    expect(app.saved[0].data.postId).toBe("p1");
    expect(app.saved[0].data.viewerKey).toBe("u_viewer"); // 登录用户跨设备同日合并
    expect(app.queries).toHaveLength(1);
    expect(app.queries[0].sql).toMatch(/`views` = COALESCE\(`views`, 0\) \+ 1/);
  });

  it("匿名：viewerKey=ip: 前缀（批次5⑥ 放开匿名）", () => {
    const post = postRow(0);
    const app = makeApp({
      findFirst: (coll) => (coll === "posts" ? post : undefined),
      byId: () => post,
    });
    const res = viewRoute(app, { legacyId: "p1" }, null);
    expect(res.status).toBe(200);
    expect(app.saved[0].data.viewerKey).toBe("ip:203.0.113.9");
  });

  it("同人同日重复（UNIQUE 冲突模拟）→ deduped 且事务早退、不加计数", () => {
    const post = postRow(5);
    const app = makeApp({
      findFirst: (coll) => (coll === "posts" ? post : undefined),
      saveShouldThrow: (rec) => rec.collection === "post_views",
    });
    const res = viewRoute(app, { legacyId: "p1" });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true, deduped: true, views: 5 });
    expect(app.queries).toHaveLength(0); // 关键：没有"去重行已提交而计数未加"的中间态
  });

  it("R-23：内部异常只进日志，响应体是固定中文文案", () => {
    const post = postRow(5);
    const app = makeApp({ findFirst: (coll) => (coll === "posts" ? post : undefined) });
    app.runInTransaction = () => {
      throw new Error("mock: 内部事务崩溃");
    };
    const res = viewRoute(app, { legacyId: "p1" });
    expect(res.status).toBe(500);
    expect(res.data.error).toBe("操作失败，请稍后重试");
    expect(String(res.data.error)).not.toContain("mock:");
  });
});

describe("cron：post_views 每日清理（只留当日+昨日）", () => {
  it("删 2 天前的行、保留窗口内行", () => {
    const h = loadHook("counters.pb.js");
    const old = new MockRecord({ id: "v_old", data: { day: "2020-01-01" } });
    const keep = new MockRecord({ id: "v_keep", data: { day: "2999-01-01" } });
    const app = makeApp({ tables: { post_views: [old, keep] } });
    h.setApp(app);
    h.crons[0].fn();
    expect(app.deleted.map((r) => r.id)).toEqual(["v_old"]);
  });
});
