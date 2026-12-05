import { describe, expect, it } from "vitest";

import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord } from "./_harness";

/**
 * 小乐额度账本（agent.pb.js）。
 *
 * 2026-12-04 改全局额度口径前，全局闸是「findRecordsByFilter 取当天前 1000 行求和」，
 * 用户破千后静默少算。这里断言的契约是：
 *   ① 每次 consume 必须同时自增个人行与 ownerId="_global" 哨兵行；
 *   ② 两个闸分别命中时都返回 400 与可读中文；
 *   ③ token 记账同时写个人行与哨兵行。
 * 真 DB 上的事务回滚语义仍走 PB 集成测试，harness 只覆盖可离线断言的部分。
 */
/** 本地开关：未配置 secret 时，钩子只认显式 LEMO_INTERNAL_ALLOW_OPEN=1（生产默认拒绝） */
const LOCAL_OPEN = { LEMO_INTERNAL_ALLOW_OPEN: "1" };

const loadAgent = (env: Record<string, string> = LOCAL_OPEN) => {
  const h = loadHook("agent.pb.js", { env });
  const fn = h.routes.find(
    (r) => r.method === "POST" && r.path === "/api/lemo/agent/usage",
  )?.fn;
  if (!fn) throw new Error("agent.pb.js 未注册 /api/lemo/agent/usage");
  return fn;
};

/** 默认（本地开关打开、未配置内部 secret）= 旧行为，供既有用例使用 */
const handler = loadAgent();

type Usage = { ok: boolean; remaining?: number; error?: string };

function usageRow(ownerId: string, count: number): MockRecord {
  return new MockRecord({ data: { ownerId, date: "2026-12-04", requestCount: count } });
}

/** counts 是「自增之后」的服务端值：钩子先 UPSERT 再回读，mock 直接给出回读结果 */
function appWithCounts(counts: { user: number; global: number }) {
  return makeApp({
    findFirst: (coll, _filter, params) => {
      if (coll !== "agent_usage_daily") return null;
      return String(params.u) === "_global"
        ? usageRow("_global", counts.global)
        : usageRow(String(params.u), counts.user);
    },
  });
}

async function consume(counts: { user: number; global: number }, auth = authOf({}, { id: "user_a1" })) {
  const app = appWithCounts(counts);
  const e = makeRouteEvent({ app, auth, body: { action: "consume" } });
  return { app, res: (await handler?.(e)) as { status: number; data: Usage } };
}

describe("小乐额度账本", () => {
  it("未登录直接 401，不写任何行", async () => {
    const app = makeApp();
    const res = (await handler?.(makeRouteEvent({ app, auth: null, body: { action: "consume" } }))) as {
      status: number;
      data: Usage;
    };
    expect(res.status).toBe(401);
    expect(app.queries).toHaveLength(0);
  });

  it("正常消耗同时自增个人行与全局哨兵行，并回剩余额度", async () => {
    const { app, res } = await consume({ user: 1, global: 7 });
    expect(res.status).toBe(200);
    expect(res.data.remaining).toBe(19);
    const inserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(inserts).toHaveLength(2);
    expect(inserts.map((q) => q.params.u)).toEqual(["user_a1", "_global"]);
    // 不再出现「扫全表求和」的读法
    expect(app.queries.some((q) => q.sql.includes("SELECT"))).toBe(false);
  });

  it("个人额度用尽 → 400，且不再自增全局行", async () => {
    const { app, res } = await consume({ user: 21, global: 1 });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain("今日提问额度已用完");
    const inserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(inserts.map((q) => q.params.u)).toEqual(["user_a1"]);
  });

  it("全局额度用尽 → 400 全站文案", async () => {
    const { res } = await consume({ user: 1, global: 101 });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain("今日全站额度已用完");
  });

  it("管理员不判上限，但仍计入全局消耗", async () => {
    const { app, res } = await consume(
      { user: 999, global: 999 },
      authOf({ isAdmin: true }, { id: "admin_x" }),
    );
    expect(res.status).toBe(200);
    expect(res.data.remaining).toBe(-1);
    const inserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(inserts.map((q) => q.params.u)).toEqual(["admin_x", "_global"]);
  });

  it("token 记账同时写个人行与全局哨兵行", async () => {
    const app = makeApp();
    const res = (await handler?.(
      makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "tokens", input: 30, output: 12 } }),
    )) as { status: number; data: Usage };
    expect(res.status).toBe(200);
    const updates = app.queries.filter((q) => q.sql.startsWith("UPDATE agent_usage_daily"));
    expect(updates).toHaveLength(2);
    expect(updates.map((q) => q.params.u)).toEqual(["user_a1", "_global"]);
    expect(updates.every((q) => q.params.n === 42)).toBe(true);
    /* 无 status 时（旧调用方）三个观测列写 0，不污染错误率 */
    expect(updates.every((q) => q.params.err === 0 && q.params.abort === 0 && q.params.ftm === 0)).toBe(true);
  });

  it("失败与中断分别计入 errorCount / abortedCount，并累加首 token 用时", async () => {
    const app = makeApp();
    const base = { action: "tokens", input: 10, output: 0 };
    await handler?.(makeRouteEvent({
      app, auth: authOf({}, { id: "user_a1" }), body: { ...base, status: "error", firstTokenMs: 1200 },
    }));
    await handler?.(makeRouteEvent({
      app, auth: authOf({}, { id: "user_a1" }), body: { ...base, status: "aborted", firstTokenMs: 0 },
    }));
    await handler?.(makeRouteEvent({
      app, auth: authOf({}, { id: "user_a1" }), body: { ...base, status: "done", firstTokenMs: 800 },
    }));
    const updates = app.queries.filter((q) => q.sql.startsWith("UPDATE agent_usage_daily"));
    expect(updates).toHaveLength(6);
    /* 每轮两行（个人 + 全局）带同一组增量 */
    const perTurn = [updates.slice(0, 2), updates.slice(2, 4), updates.slice(4, 6)];
    expect(perTurn.map((pair) => pair.map((q) => q.params.err))).toEqual([[1, 1], [0, 0], [0, 0]]);
    expect(perTurn.map((pair) => pair.map((q) => q.params.abort))).toEqual([[0, 0], [1, 1], [0, 0]]);
    expect(perTurn.map((pair) => pair.map((q) => q.params.ftm))).toEqual([[1200, 1200], [0, 0], [800, 800]]);
  });

  it("未知 action 返回 400", async () => {
    const app = makeApp();
    const res = (await handler?.(
      makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "reset" } }),
    )) as { status: number; data: Usage };
    expect(res.status).toBe(400);
    expect(app.queries).toHaveLength(0);
  });
});

/**
 * V3.1.1 信任边界：浏览器持用户 token 直连 PB 也会带 e.auth，光看身份区分不出
 * "真模型请求"与"手工刷额度"。配了 LEMO_INTERNAL_SECRET 后必须带内部头。
 */
describe("内部凭证（LEMO_INTERNAL_SECRET）", () => {
  const ENV = { LEMO_INTERNAL_SECRET: "s3cret-key-0123456789" };
  const run = (
    h: ReturnType<typeof loadAgent>,
    headers: Record<string, string> | undefined,
    app = appWithCounts({ user: 1, global: 1 }),
    auth = authOf({}, { id: "user_a1" }),
  ) =>
    h(makeRouteEvent({ app, auth, body: { action: "consume" }, headers })) as {
      status: number;
      data: Usage;
    };

  it("未配置 secret 且未开本地开关 → 503（生产漏配不能静默放行）", () => {
    const app = makeApp();
    const res = run(loadAgent({}), undefined, app);
    expect(res.status).toBe(503);
    expect(String(res.data.error)).toContain("未配置内部凭证");
    expect(app.queries).toHaveLength(0);
  });

  it("本地开关 LEMO_INTERNAL_ALLOW_OPEN=1 → 未配置 secret 时维持旧行为", () => {
    const res = run(loadAgent(LOCAL_OPEN), undefined);
    expect(res.status).toBe(200);
  });

  it("已配置：缺头 / 错头 → 401，且不写任何行", () => {
    const h = loadAgent(ENV);
    const noHeader = run(h, undefined, makeApp());
    expect(noHeader.status).toBe(401);
    expect(noHeader.data.error).toBe("额度服务仅限内部调用");

    const wrong = makeApp();
    expect(run(h, { "X-Lemo-Internal-Key": "guess" }, wrong).status).toBe(401);
    expect(wrong.queries).toHaveLength(0);

    /* 下划线拼写（PB 规范化后的形状）也不能当成密钥通过 */
    const underscore = makeApp();
    expect(run(h, { "x_lemo_internal_key": "guess" }, underscore).status).toBe(401);
    expect(underscore.queries).toHaveLength(0);
  });

  it("已配置：原样头名与规范化名都能读到 → 200", () => {
    const ok = run(loadAgent(ENV), { "X-Lemo-Internal-Key": ENV.LEMO_INTERNAL_SECRET });
    expect(ok.status).toBe(200);
    expect(ok.data.remaining).toBe(19);

    const lower = run(loadAgent(ENV), { "x-lemo-internal-key": ENV.LEMO_INTERNAL_SECRET });
    expect(lower.status).toBe(200);
  });

  it("tokens 记账同样受内部凭证保护", () => {
    const h = loadAgent(ENV);
    const app = makeApp();
    const res = h(makeRouteEvent({
      app, auth: authOf({}, { id: "user_a1" }), body: { action: "tokens", input: 1, output: 1 },
    })) as { status: number };
    expect(res.status).toBe(401);
    expect(app.queries).toHaveLength(0);
  });
});
