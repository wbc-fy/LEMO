/**
 * R-12 复审业务限流契约：独立原子计数表 rate_counters。
 *
 * 缺陷背景（旧实现）：账号级/目标级次数用 `findRecordsByFilter("comments",
 * "authorId=… && created>=…")` 数**业务记录**。用户/管理员把评论、私信、关注、
 * 举报删掉后计数瞬间归零 → 删了再发可无限绕过；且这类"先查后写"在并发下
 * 没有占位语义（30/40 个请求同时看到 count=9 会一起放行）。
 *
 * 新契约（本组用例只认这一条通道）：
 *   - 每次判定 = 单条原子 SQL
 *     `INSERT INTO rate_counters … ON CONFLICT(bucket, windowStart)
 *      DO UPDATE SET count = count + 1 WHERE count < {:limit}`；
 *     rowsAffected=1 放行、0 = 超额 429、SQL 异常 503（失败关闭）；
 *   - 计数只落在 rate_counters，**不得再数 comments/private_messages/follows/reports**；
 *   - windowStart 由服务端按固定窗口向下取整（定长 UTC "YYYY-MM-DD HH:MM:SS"）；
 *   - 举报目标桶按举报人去重、且不再拦新举报人（只记数不 429）。
 */
import { describe, expect, it, vi } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";
import type { AppMock } from "./_harness";

/** 原子占位 SQL 的特征（三个条件缺一不算原子限流） */
const ATOMIC_SQL =
  /INSERT INTO rate_counters \(id, bucket, windowStart, count, created, updated\)[\s\S]*ON CONFLICT\(bucket, windowStart\) DO UPDATE SET count = count \+ 1[\s\S]*WHERE count < \{:limit\}/;

/** 非阻塞记账 SQL（举报目标桶：只累加，不设上限条件） */
const RECORD_SQL =
  /INSERT INTO rate_counters \(id, bucket, windowStart, count, created, updated\)[\s\S]*ON CONFLICT\(bucket, windowStart\) DO UPDATE SET count = count \+ 1/;

function userAuth(fields: Record<string, unknown> = {}, id = "u1") {
  const auth = authOf(fields, { id });
  (auth as unknown as { collection: () => { name: string } }).collection = () => ({ name: "users" });
  return auth;
}

/** 评论 create 事件：绕过其它校验的最小上下文（目标帖已发布、词表为空） */
function commentEvent(opts: {
  app: AppMock;
  data?: Record<string, unknown>;
  auth?: ReturnType<typeof userAuth>;
}) {
  const rec = new MockRecord({
    collection: "comments",
    data: { postId: "p1", text: "hi", authorId: "u1", targetType: "post", ...opts.data },
  });
  return makeRecordEvent({
    collection: "comments",
    record: rec,
    auth: opts.auth ?? userAuth({ handle: "u1", name: "U" }, "u1"),
    app: opts.app,
  });
}

/** 评论下游校验用：目标帖解析命中 */
function postsTable() {
  return {
    byFilter: (coll: string) =>
      coll === "posts"
        ? [new MockRecord({ id: "postrec1", data: { status: "published", authorId: "u1", legacyId: "p1" } })]
        : [],
  };
}

/** 按 bucket 名取回该桶的原子 SQL 调用 */
function queryFor(app: AppMock, bucket: string) {
  return app.queries.find((q) => q.params && q.params.b === bucket);
}

/** windowStart 定长 UTC 且能被窗口长度整除（向下取整的证据） */
function assertWindowStart(ws: unknown, windowSeconds: number) {
  expect(typeof ws).toBe("string");
  const text = String(ws);
  expect(text).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  const ms = new Date(text.replace(" ", "T") + "Z").getTime();
  expect(Number.isFinite(ms)).toBe(true);
  expect(ms % (windowSeconds * 1000)).toBe(0);
  expect(Date.now() - ms).toBeLessThan(windowSeconds * 1000);
  expect(ms).toBeLessThanOrEqual(Date.now());
}

describe("评论限流：独立原子计数表（moderation）", () => {
  const hook = (env: Record<string, string> = {}) => loadHook("moderation.pb.js", { env });

  it("账号桶第 11 条 → 429 且不续链（rowsAffected=0）", () => {
    const app = makeApp({ rowsAffected: () => 0, ...postsTable() });
    const e = commentEvent({ app });
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
    const q = queryFor(app, "comment:user:u1");
    expect(q).toBeTruthy();
    expect(q!.sql).toMatch(ATOMIC_SQL);
    expect(q!.params.limit).toBe(10);
    assertWindowStart(q!.params.w, 60);
  });

  it("账号桶放行后目标桶超额 → 429（评论目标 60/小时）", () => {
    const app = makeApp({
      rowsAffected: (_sql, params) => (params.b === "comment:target:p1" ? 0 : 1),
      ...postsTable(),
    });
    const e = commentEvent({ app });
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
    const buckets = app.queries.map((q) => q.params.b);
    expect(buckets).toEqual(["comment:user:u1", "comment:target:p1", "risk:blocked"]);
    expect(queryFor(app, "risk:blocked")?.params.b).toBe("risk:blocked");
    const target = queryFor(app, "comment:target:p1")!;
    expect(target.params.limit).toBe(60);
    assertWindowStart(target.params.w, 3600);
  });

  it("两桶都放行 → 续链；且不再查询评论业务记录（删记录无法重置计数）", () => {
    const app = makeApp({
      /* 任何按业务记录统计的查询都直接炸：新实现只允许 rate_counters */
      byFilter: (coll: string) => {
        if (coll === "comments" || coll === "private_messages") throw new Error("不应统计业务记录");
        return postsTable().byFilter(coll);
      },
      rowsAffected: () => 1,
    });
    const e = commentEvent({ app });
    handlerOf(hook(), "onRecordCreateRequest")(e.e);
    expect(e.nextCount()).toBe(1);
    const counters = app.queries.filter(q => !q.sql.includes("lemo_patrol_config"));
    expect(counters.length).toBe(2);
    for (const q of counters) expect(q.sql).toMatch(ATOMIC_SQL);
  });

  it("阈值 env 覆盖 + 窗口缩放只认显式 LEMO_LIMIT_WINDOW_SCALE", ({ onTestFinished }) => {
    // 让计数与断言共享固定时钟，避免执行途中跨越 2 秒窗口。
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(new Date("2026-12-22T10:15:03.999Z"));
    const app = makeApp({ rowsAffected: () => 1, ...postsTable() });
    const e = commentEvent({ app });
    handlerOf(
      loadHook("moderation.pb.js", { clock: Date, env: { LEMO_LIMIT_COMMENT_PER_MIN: "3", LEMO_LIMIT_WINDOW_SCALE: "30" } }),
      "onRecordCreateRequest",
    )(e.e);
    const q = queryFor(app, "comment:user:u1")!;
    expect(q.params.limit).toBe(3);
    /* 60 秒 / 30 = 2 秒固定窗口 */
    expect(q.params.w).toBe("2026-12-22 10:15:02");
    assertWindowStart(q.params.w, 2);
  });

  it("窗口缩放非法值 → 回落 1（不缩放）", () => {
    const app = makeApp({ rowsAffected: () => 1, ...postsTable() });
    const e = commentEvent({ app });
    handlerOf(hook({ LEMO_LIMIT_WINDOW_SCALE: "abc" }), "onRecordCreateRequest")(e.e);
    assertWindowStart(queryFor(app, "comment:user:u1")!.params.w, 60);
  });

  it("原子 SQL 异常 → 503 失败关闭（不退化为无限流）", () => {
    const app = makeApp({ ...postsTable() });
    /* 覆盖 db()：模拟磁盘/锁异常（失败必须关闭，不能放行） */
    (app as unknown as { db: () => unknown }).db = () => ({
      newQuery: () => ({
        bind: () => ({
          execute: () => {
            throw new Error("database is locked");
          },
        }),
      }),
    });
    const e = commentEvent({ app });
    let status = 0;
    try {
      handlerOf(hook(), "onRecordCreateRequest")(e.e);
    } catch (err) {
      status = Number((err as { status?: number }).status || 0);
    }
    expect(status).toBe(503);
    expect(e.nextCount()).toBe(0);
  });

  it("超管豁免：不写计数", () => {
    /* 超管评论走"代发"分支（作者从 users 行解析），这里只关心计数表未被写 */
    const app = makeApp({
      byFilter: (coll: string) => {
        if (coll === "users") return [new MockRecord({ id: "u1", data: { handle: "u1", name: "U" } })];
        return postsTable().byFilter(coll);
      },
    });
    const rec = new MockRecord({
      collection: "comments",
      data: { postId: "p1", text: "hi", authorId: "u1", targetType: "post" },
    });
    const e = makeRecordEvent({
      collection: "comments",
      record: rec,
      auth: authOf({}, { id: "root", superuser: true }),
      app,
    });
    handlerOf(hook(), "onRecordCreateRequest")(e.e);
    expect(app.queries.length).toBe(0);
    expect(e.nextCount()).toBe(1);
  });
});

describe("私信限流：独立原子计数表（moderation）", () => {
  it("发送方桶 20/分钟、peer 桶 60/小时，第 21 条 429", () => {
    const app = makeApp({ rowsAffected: () => 0 });
    const rec = new MockRecord({
      collection: "private_messages",
      data: { senderId: "u1", recipientId: "u2", text: "hi" },
    });
    const e = makeRecordEvent({ collection: "private_messages", record: rec, auth: userAuth({}, "u1"), app });
    expect(() => handlerOf(loadHook("moderation.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
    const q = queryFor(app, "dm:user:u1")!;
    expect(q.sql).toMatch(ATOMIC_SQL);
    expect(q.params.limit).toBe(20);
    assertWindowStart(q.params.w, 60);
  });

  it("peer 桶键 = dm:peer:<发送者>:<接收者>，60/小时", () => {
    const app = makeApp({
      rowsAffected: (_sql, params) => (params.b === "dm:peer:u1:u2" ? 0 : 1),
    });
    const rec = new MockRecord({
      collection: "private_messages",
      data: { senderId: "u1", recipientId: "u2", text: "hi" },
    });
    const e = makeRecordEvent({ collection: "private_messages", record: rec, auth: userAuth({}, "u1"), app });
    expect(() => handlerOf(loadHook("moderation.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    const q = queryFor(app, "dm:peer:u1:u2")!;
    expect(q.params.limit).toBe(60);
    assertWindowStart(q.params.w, 3600);
  });
});

describe("关注限流：独立原子计数表（follows）", () => {
  function followEvent(app: AppMock) {
    const rec = new MockRecord({ collection: "follows", data: { ownerId: "u1", targetId: "u2" } });
    return makeRecordEvent({ collection: "follows", record: rec, auth: userAuth({}, "u1"), app });
  }

  it("账号桶 30/小时，第 31 个 429", () => {
    const app = makeApp({
      rowsAffected: (_sql, params) => (params.b === "follow:user:u1" ? 0 : 1),
      byFilter: (coll: string) => (coll === "users" ? [new MockRecord({ id: "u2", data: {} })] : []),
    });
    const e = followEvent(app);
    expect(() => handlerOf(loadHook("follows.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
    const q = queryFor(app, "follow:user:u1")!;
    expect(q.sql).toMatch(ATOMIC_SQL);
    expect(q.params.limit).toBe(30);
    assertWindowStart(q.params.w, 3600);
  });

  it("目标桶 200/小时（第二桶）", () => {
    const app = makeApp({
      rowsAffected: (_sql, params) => (params.b === "follow:target:u2" ? 0 : 1),
      byFilter: (coll: string) => (coll === "users" ? [new MockRecord({ id: "u2", data: {} })] : []),
    });
    const e = followEvent(app);
    expect(() => handlerOf(loadHook("follows.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    const q = queryFor(app, "follow:target:u2")!;
    expect(q.params.limit).toBe(200);
  });
});

describe("举报限流：账号级硬上限 + 目标级不再误伤新举报人（limits）", () => {
  const hook = () => loadHook("limits.pb.js");
  function reportEvent(app: AppMock, data: Record<string, unknown> = {}) {
    const rec = new MockRecord({
      collection: "reports",
      data: { reporterId: "u1", targetKind: "post", targetId: "t1", reason: "ad", ...data },
    });
    return makeRecordEvent({ collection: "reports", record: rec, auth: authOf({}, { id: "u1" }), app });
  }

  it("账号 24h 第 11 条 → 429（report:user 桶 10/日）", () => {
    const app = makeApp({ rowsAffected: (_sql, params) => (params.b === "report:user:u1" ? 0 : 1) });
    const e = reportEvent(app);
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
    const q = queryFor(app, "report:user:u1")!;
    expect(q.sql).toMatch(ATOMIC_SQL);
    expect(q.params.limit).toBe(10);
    assertWindowStart(q.params.w, 86400);
  });

  it("同人同目标重复举报：不计入任何额度（交给唯一索引 400/幂等）", () => {
    const app = makeApp({
      findFirst: () => new MockRecord({ id: "r0", data: { reporterId: "u1", targetKind: "post", targetId: "t1" } }),
    });
    const e = reportEvent(app);
    handlerOf(hook(), "onRecordCreateRequest")(e.e);
    expect(e.nextCount()).toBe(1);
    expect(app.queries.length).toBe(0);
  });

  it("目标桶只记账不拒：不同举报人继续放行（第 21 个不同举报人不再被误伤）", () => {
    /* 目标桶即使已到/超阈值（rowsAffected=0），也不得 429；账号桶正常放行 */
    const app = makeApp({
      rowsAffected: (_sql, params) => (String(params.b).startsWith("report:target:") ? 0 : 1),
      byFilter: (coll: string, _filter: string, _sort: string, _limit: number, _offset: number, params: Record<string, unknown>) =>
        coll === "rate_counters" && params && params.b === "report:target:t1"
          ? [new MockRecord({ id: "c1", data: { bucket: "report:target:t1", count: 21 } })]
          : [],
    });
    const e = reportEvent(app);
    handlerOf(hook(), "onRecordCreateRequest")(e.e);
    expect(e.nextCount()).toBe(1);
    const q = queryFor(app, "report:target:t1");
    expect(q).toBeTruthy();
    expect(q!.sql).toMatch(RECORD_SQL);
    expect(q!.sql).not.toContain("WHERE count <");
  });

  it("限额查询自身异常 → 503 失败关闭", () => {
    const app = makeApp({ rowsAffected: () => { throw new Error("db down"); } });
    const e = reportEvent(app);
    let status = 0;
    try {
      handlerOf(hook(), "onRecordCreateRequest")(e.e);
    } catch (err) {
      status = Number((err as { status?: number }).status || 0);
    }
    expect(status).toBe(503);
    expect(e.nextCount()).toBe(0);
  });

  it("超管豁免：不写计数", () => {
    const app = makeApp({});
    const rec = new MockRecord({
      collection: "reports",
      data: { reporterId: "root", targetKind: "post", targetId: "t1" },
    });
    const e = makeRecordEvent({
      collection: "reports",
      record: rec,
      auth: authOf({}, { id: "root", superuser: true }),
      app,
    });
    handlerOf(hook(), "onRecordCreateRequest")(e.e);
    expect(app.queries.length).toBe(0);
    expect(e.nextCount()).toBe(1);
  });
});
