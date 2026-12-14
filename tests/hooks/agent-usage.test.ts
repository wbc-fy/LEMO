import { describe, expect, it } from "vitest";

import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord } from "./_harness";

/**
 * 小乐额度账本（agent.pb.js）——V3.1.3 请求级幂等契约：
 *   ① consume 同 (ownerId,requestId) 只扣一次，重复请求原样返回首次 remaining；
 *   ② tokens 同 requestId 只结算一次，并发/重复结算只有一个赢家；
 *   ③ 个人 + 全局日账本在同一事务里 UPSERT，日期取请求行的 date（跨零点不写错行）；
 *   ④ 未知 requestId 结算 → 400；缺 requestId → 400；
 *   ⑤ 失败/中断/超时同样落状态与已产生 token。
 * 真 DB 上的 UNIQUE / 事务回滚 / 并发语义走 PB 集成测试，harness 只做离线约束。
 */
/** 本地开关：未配置 secret 时，钩子只认显式 LEMO_INTERNAL_ALLOW_OPEN=1（生产默认拒绝） */
const LOCAL_OPEN = { LEMO_INTERNAL_ALLOW_OPEN: "1" };
const RID = "req-12345678";

const loadAgent = (env: Record<string, string> = LOCAL_OPEN) => {
  const h = loadHook("agent.pb.js", { env });
  const fn = h.routes.find(
    (r) => r.method === "POST" && r.path === "/api/lemo/agent/usage",
  )?.fn;
  if (!fn) throw new Error("agent.pb.js 未注册 /api/lemo/agent/usage");
  return fn;
};

/** 默认（本地开关打开、未配置内部 secret） */
const handler = loadAgent();

type Usage = { ok: boolean; remaining?: number; error?: string; duplicate?: boolean };

function usageRow(ownerId: string, count: number, date = "2026-12-04"): MockRecord {
  return new MockRecord({ data: { ownerId, date, requestCount: count } });
}

function requestRow(options: { state?: string; date?: string; remaining?: number; requestId?: string } = {}): MockRecord {
  return new MockRecord({
    id: "row_req_1",
    data: {
      requestId: options.requestId ?? RID,
      ownerId: "user_a1",
      date: options.date ?? "2026-12-04",
      state: options.state ?? "reserved",
      remaining: options.remaining ?? 19,
    },
  });
}

/** counts 是「自增之后」的服务端值：钩子先 UPSERT 再回读，mock 直接给出回读结果 */
function appWith(opts: {
  counts?: { user: number; global: number };
  request?: MockRecord;
  rowsAffected?: (sql: string, params: Record<string, unknown>) => number;
} = {}) {
  const counts = opts.counts ?? { user: 1, global: 1 };
  return makeApp({
    findFirst: (coll, _filter, params) => {
      if (coll === "agent_usage_daily") {
        return String(params.u) === "_global"
          ? usageRow("_global", counts.global)
          : usageRow(String(params.u), counts.user);
      }
      if (coll === "agent_usage_requests") return opts.request ?? requestRow();
      return null;
    },
    rowsAffected: opts.rowsAffected,
  });
}

async function consume(
  counts: { user: number; global: number },
  extra: { auth?: MockRecord; requestId?: string; rowsAffected?: (sql: string, params: Record<string, unknown>) => number } = {},
) {
  const app = appWith({ counts, rowsAffected: extra.rowsAffected });
  const res = (await handler?.(
    makeRouteEvent({
      app,
      auth: extra.auth ?? authOf({}, { id: "user_a1" }),
      body: { action: "consume", requestId: extra.requestId ?? RID },
    }),
  )) as { status: number; data: Usage };
  return { app, res };
}

async function settle(body: Record<string, unknown>, opts: Parameters<typeof appWith>[0] = {}) {
  const app = appWith(opts);
  const res = (await handler?.(
    makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "tokens", requestId: RID, ...body } }),
  )) as { status: number; data: Usage };
  return { app, res };
}

describe("小乐额度账本 · consume 幂等", () => {
  it("未登录 401；缺 requestId / 太短 400，且不写行", async () => {
    const anonymous = makeApp();
    expect(((await handler?.(makeRouteEvent({ app: anonymous, auth: null, body: { action: "consume", requestId: RID } }))) as { status: number }).status).toBe(401);

    for (const bad of ["", "short"]) {
      const app = makeApp();
      const res = (await handler?.(
        makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "consume", requestId: bad } }),
      )) as { status: number; data: Usage };
      expect(res.status).toBe(400);
      expect(String(res.data.error)).toContain("请求标识");
      expect(app.queries).toHaveLength(0);
    }
  });

  it("首次 consume：写幂等行 + 自增个人/全局，并回剩余额度", async () => {
    const { app, res } = await consume({ user: 1, global: 7 });
    expect(res.status).toBe(200);
    expect(res.data.remaining).toBe(19);
    expect(res.data.duplicate).toBe(false);

    const reserve = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_requests"));
    expect(reserve).toHaveLength(1);
    expect(reserve[0].params.r).toBe(RID);

    const inserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(inserts.map((q) => q.params.u)).toEqual(["user_a1", "_global"]);
  });

  it("同一 requestId 重复 consume：不再自增，原样返回首次 remaining", async () => {
    const { app, res } = await consume(
      { user: 9, global: 9 },
      {
        rowsAffected: (sql) => (sql.startsWith("INSERT INTO agent_usage_requests") ? 0 : 1),
      },
    );
    expect(res.status).toBe(200);
    expect(res.data.duplicate).toBe(true);
    expect(res.data.remaining).toBe(19);
    expect(app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"))).toHaveLength(0);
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
      { auth: authOf({ isAdmin: true }, { id: "admin_x" }) },
    );
    expect(res.status).toBe(200);
    expect(res.data.remaining).toBe(-1);
    const inserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(inserts.map((q) => q.params.u)).toEqual(["admin_x", "_global"]);
  });
});

describe("小乐额度账本 · tokens 幂等结算", () => {
  it("首次结算：条件更新 reserved→settled，个人 + 全局各 UPSERT 一次", async () => {
    const { app, res } = await settle({ input: 30, output: 12 });
    expect(res.status).toBe(200);
    expect(res.data.duplicate).toBe(false);

    const claim = app.queries.filter((q) => q.sql.includes("SET state = 'settled'"));
    expect(claim).toHaveLength(1);
    const upserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(upserts.map((q) => q.params.u)).toEqual(["user_a1", "_global"]);
    expect(upserts.every((q) => q.params.n === 42)).toBe(true);
    /* 无 status（旧调用方）三个观测列写 0 */
    expect(upserts.every((q) => q.params.err === 0 && q.params.abort === 0 && q.params.ftm === 0)).toBe(true);
  });

  it("P2-G 新增 citations/providerTimings 合法通过；非法仍整条丢弃；超限保留原指标", async () => {
    const valid = {
      mode: "answer",
      retrievalState: "started",
      skipped: false,
      skipReason: null,
      retrieved: true,
      health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 5 },
      retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 1, elapsedMs: 10 },
      evidence: {
        candidates: { items: 1, chars: 10, tokens: 5 },
        injected: { items: 1, chars: 10, tokens: 5 },
      },
      timings: { firstTokenMs: 100, knowledgeTurnMs: 15, totalMs: 500 },
      concurrency: {
        activeAtStart: 1,
        activeAtEnd: 1,
        maxActive: 1,
        maxActiveSince: "2026-12-10T02:00:00.000Z",
        processStartedAt: "2026-12-10T01:00:00.000Z",
        limit: 2,
        scope: "process_since_start",
      },
      citations: {
        injected: 1,
        raw: 2,
        styled: 2,
        legal: 1,
        legalOccurrences: 2,
        invalid: 0,
        dropped: 0,
        unused: 0,
        emittedSources: 1,
        eventSent: true,
      },
      providerTimings: [
        {
          stage: "done",
          httpStatus: 200,
          requestStartedAt: "2026-12-11T02:00:00.000Z",
          headersMs: 10,
          firstSseDataMs: 20,
          firstTextMs: 30,
          endedMs: 40,
          doneMs: 40,
          aborted: false,
          errorKind: null,
        },
      ],
      /* 2026-12-14：按账号灰度字段（answer 专用；旧行可缺省）。 */
      grayCohort: "percent",
      grayDenied: false,
    };
    const ok = await settle({ input: 1, output: 1, knowledgeMetrics: valid });
    const claimOk = ok.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claimOk?.params.km)).toContain('"legalOccurrences":2');
    expect(String(claimOk?.params.km)).toContain('"providerTimings"');
    expect(String(claimOk?.params.km)).toContain('"grayCohort":"percent"');

    /* 灰度未命中的合法形态：answer + skipped + gray_denied。 */
    const grayDeniedMetrics = {
      ...valid,
      retrievalState: "skipped",
      skipped: true,
      skipReason: "gray_denied",
      retrieved: false,
      health: { outcome: "skipped", cached: false, networkCalls: 0, elapsedMs: 0 },
      retrieval: {
        outcome: "skipped",
        reason: null,
        status: null,
        evidenceStatus: null,
        hits: 0,
        elapsedMs: 0,
      },
      evidence: {
        candidates: { items: 0, chars: 0, tokens: 0 },
        injected: { items: 0, chars: 0, tokens: 0 },
      },
      timings: { firstTokenMs: 0, knowledgeTurnMs: 0, totalMs: 500 },
      grayCohort: "denied",
      grayDenied: true,
    };
    const grayOk = await settle({ input: 1, output: 1, knowledgeMetrics: grayDeniedMetrics });
    const grayClaim = grayOk.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(grayClaim?.params.km)).toContain('"grayDenied":true');

    /* 非法新增指标：整条丢弃，但结算照旧成功。 */
    const invalidVariants: Record<string, unknown>[] = [
      { ...valid, citations: { ...valid.citations, eventSent: false } },
      { ...valid, citations: { ...valid.citations, legalOccurrences: 99 } },
      { ...valid, citations: { ...valid.citations, legal: -1 } },
      { ...valid, providerTimings: [{ ...valid.providerTimings[0], stage: "made_up" }] },
      { ...valid, providerTimings: [{ ...valid.providerTimings[0], endedMs: -1 }] },
      { ...valid, providerTimings: [{ ...valid.providerTimings[0], requestStartedAt: "2026-12-11 02:00:00" }] },
      { ...valid, providerTimings: [{ ...valid.providerTimings[0], errorKind: "boom" }] },
      /* 灰度字段必须成对且语义自洽。 */
      { ...valid, grayCohort: undefined },
      { ...valid, grayCohort: "denied", grayDenied: false },
      { ...valid, grayCohort: "percent", grayDenied: true },
      { ...grayDeniedMetrics, skipReason: "disabled" },
    ];
    for (const knowledgeMetrics of invalidVariants) {
      const { app, res } = await settle({ input: 1, output: 1, knowledgeMetrics });
      expect(res.status).toBe(200);
      const claim = app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
      expect(claim).toBeTruthy();
      expect(claim?.params.km).toBeNull();
    }

    /* 合法字段的取值范围本身有界：8 条 timing + 引用计数仍在 4000 字符内。
       这里断言"最满的合法新增指标"能完整保留；4000 兜底只对超限数据生效。 */
    const bigTimings = Array.from({ length: 8 }, () => ({
      ...valid.providerTimings[0],
      requestStartedAt: "2026-12-11T02:00:00.000Z",
    }));
    const full = await settle({
      input: 1,
      output: 1,
      knowledgeMetrics: { ...valid, providerTimings: bigTimings },
    });
    const claimFull = full.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    const encoded = String(claimFull?.params.km ?? "");
    expect(encoded).toContain('"mode":"answer"');
    expect(encoded).toContain('"providerTimings"');
    expect(encoded.length).toBeLessThanOrEqual(4000);
  });

  it("P2-F1 结算写入 knowledgeMetrics JSON；未知字段/超长内容丢弃", async () => {
    const validMetrics = {
      mode: "answer",
      retrievalState: "started",
      skipped: false,
      skipReason: null,
      retrieved: true,
      health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 5 },
      retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 1, elapsedMs: 10 },
      evidence: {
        candidates: { items: 1, chars: 10, tokens: 5 },
        injected: { items: 1, chars: 10, tokens: 5 },
      },
      timings: { firstTokenMs: 100, knowledgeTurnMs: 15, totalMs: 500 },
      concurrency: {
        activeAtStart: 1,
        activeAtEnd: 1,
        maxActive: 1,
        maxActiveSince: "2026-12-10T02:00:00.000Z",
        processStartedAt: "2026-12-10T01:00:00.000Z",
        limit: 2,
        scope: "process_since_start",
      },
    };
    const withMetrics = await settle({ input: 1, output: 1, knowledgeMetrics: validMetrics });
    const claim = withMetrics.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claim?.params.km)).toContain('"mode":"answer"');
    expect(String(claim?.params.km)).not.toContain("junk");

    const extra = await settle({
      input: 1,
      output: 1,
      knowledgeMetrics: { ...validMetrics, junk: "not-allowed" },
    });
    const claimExtra = extra.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(claimExtra?.params.km).toBeNull();

    const oversized = await settle({
      input: 1,
      output: 1,
      knowledgeMetrics: { ...validMetrics, concurrency: { ...validMetrics.concurrency, maxActiveSince: "x".repeat(5000) } },
    });
    const claim2 = oversized.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(claim2?.params.km).toBeNull();
  });

  it("S1 知识指标全字段严格校验：嵌套冒名/越界/非法枚举/语义矛盾均丢弃且结算成功", async () => {
    const valid = {
      mode: "answer",
      retrievalState: "started",
      skipped: false,
      skipReason: null,
      retrieved: true,
      health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 5 },
      retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 1, elapsedMs: 10 },
      evidence: {
        candidates: { items: 1, chars: 10, tokens: 5 },
        injected: { items: 1, chars: 10, tokens: 5 },
      },
      timings: { firstTokenMs: 100, knowledgeTurnMs: 15, totalMs: 500 },
      concurrency: {
        activeAtStart: 1,
        activeAtEnd: 1,
        maxActive: 1,
        maxActiveSince: "2026-12-10T02:00:00.000Z",
        processStartedAt: "2026-12-10T01:00:00.000Z",
        limit: 2,
        scope: "process_since_start",
      },
    };
    const variants: Record<string, unknown>[] = [
      { ...valid, note: "用户原文" },
      { ...valid, health: { ...valid.health, outcome: { text: "用户原文" } } },
      { ...valid, health: { ...valid.health, elapsedMs: -1 } },
      { ...valid, retrieval: { ...valid.retrieval, hits: 11 } },
      { ...valid, retrieval: { ...valid.retrieval, status: 99 } },
      { ...valid, retrieval: { ...valid.retrieval, reason: "用户原文" } },
      { ...valid, evidence: { ...valid.evidence, candidates: { items: {}, chars: 1, tokens: 1 } } },
      { ...valid, timings: { ...valid.timings, totalMs: -1 } },
      { ...valid, concurrency: { ...valid.concurrency, limit: 0 } },
      { ...valid, concurrency: { ...valid.concurrency, scope: "lifetime" } },
      { ...valid, concurrency: { ...valid.concurrency, processStartedAt: "not-a-date" } },
      { ...valid, skipReason: "用户原文".repeat(30) },
      { ...valid, retrievalState: "started", retrieved: false },
    ];
    for (const knowledgeMetrics of variants) {
      const { app, res } = await settle({ input: 1, output: 1, knowledgeMetrics });
      expect(res.status).toBe(200);
      const claim = app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
      expect(claim, JSON.stringify(knowledgeMetrics).slice(0, 120)).toBeTruthy();
      expect(claim?.params.km).toBeNull();
    }
    const ok = await settle({ input: 1, output: 1, knowledgeMetrics: valid });
    const claimOk = ok.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claimOk?.params.km)).toContain('"process_since_start"');
  });

  it("S3 指标 ISO 完整格式与检索状态语义一致性：非法整条丢弃，结算照常成功", async () => {
    const valid = {
      mode: "answer",
      retrievalState: "started",
      skipped: false,
      skipReason: null,
      retrieved: true,
      health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 5 },
      retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 1, elapsedMs: 10 },
      evidence: {
        candidates: { items: 1, chars: 10, tokens: 5 },
        injected: { items: 1, chars: 10, tokens: 5 },
      },
      timings: { firstTokenMs: 100, knowledgeTurnMs: 15, totalMs: 500 },
      concurrency: {
        activeAtStart: 1,
        activeAtEnd: 1,
        maxActive: 1,
        maxActiveSince: "2026-12-10T10:00:00.000+08:00",
        processStartedAt: "2026-12-10T09:00:00Z",
        limit: 2,
        scope: "process_since_start",
      },
    };
    const skipped = {
      ...valid,
      retrievalState: "skipped",
      skipped: true,
      skipReason: "pure_calculation",
      retrieved: false,
      health: { outcome: "skipped", cached: false, networkCalls: 0, elapsedMs: 0 },
      retrieval: { outcome: "skipped", reason: null, status: null, evidenceStatus: null, hits: 0, elapsedMs: 0 },
      evidence: {
        candidates: { items: 0, chars: 0, tokens: 0 },
        injected: { items: 0, chars: 0, tokens: 0 },
      },
      timings: { firstTokenMs: 0, knowledgeTurnMs: 0, totalMs: 40 },
    };
    const variants: Record<string, unknown>[] = [
      /* ISO 完整格式：缺时区 / 月份越界 / 非法日历日 / 尾部垃圾 */
      { ...valid, concurrency: { ...valid.concurrency, processStartedAt: "2026-12-10T01:00:00" } },
      { ...valid, concurrency: { ...valid.concurrency, processStartedAt: "2026-13-10T01:00:00Z" } },
      { ...valid, concurrency: { ...valid.concurrency, maxActiveSince: "2026-02-30T01:00:00Z" } },
      { ...valid, concurrency: { ...valid.concurrency, maxActiveSince: "2026-12-10T01:00:00Zx" } },
      /* 检索状态语义：started 但健康未通过 / 注入多于候选 / 0 项却记字符 */
      { ...valid, health: { ...valid.health, outcome: "skipped" } },
      { ...valid, evidence: { candidates: { items: 1, chars: 10, tokens: 5 }, injected: { items: 2, chars: 10, tokens: 5 } } },
      { ...valid, evidence: { candidates: { items: 0, chars: 10, tokens: 0 }, injected: { items: 0, chars: 0, tokens: 0 } } },
      /* 跳过态却缺 skipReason / 未发起检索却带证据与健康 ok */
      { ...skipped, skipReason: null },
      { ...skipped, health: { ...skipped.health, outcome: "ok" } },
      { ...skipped, retrieval: { ...skipped.retrieval, hits: 1 } },
      /* 时间自洽：子耗时长于父耗时 */
      { ...valid, timings: { firstTokenMs: 100, knowledgeTurnMs: 15, totalMs: 10 } },
      { ...valid, health: { ...valid.health, elapsedMs: 60 } },
      /* 并发自洽：末端并发超过峰值 */
      { ...valid, concurrency: { ...valid.concurrency, activeAtEnd: 3 } },
    ];
    for (const knowledgeMetrics of variants) {
      const { app, res } = await settle({ input: 1, output: 1, knowledgeMetrics });
      expect(res.status).toBe(200);
      const claim = app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
      expect(claim, JSON.stringify(knowledgeMetrics).slice(0, 140)).toBeTruthy();
      expect(claim?.params.km).toBeNull();
    }
    /* 合法：带 +08:00 时区的 started 与 skipped 都应落库 */
    for (const knowledgeMetrics of [valid, skipped]) {
      const { app, res } = await settle({ input: 1, output: 1, knowledgeMetrics });
      expect(res.status).toBe(200);
      const claim = app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
      expect(String(claim?.params.km)).toContain('"process_since_start"');
    }
  });

  it("重复结算（条件更新 0 行）→ 不再写日账本", async () => {
    const { app, res } = await settle({ input: 30, output: 12 }, {
      request: requestRow({ state: "settled" }),
      rowsAffected: (sql) => (sql.includes("SET state = 'settled'") ? 0 : 1),
    });
    expect(res.status).toBe(200);
    expect(res.data.duplicate).toBe(true);
    expect(app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"))).toHaveLength(0);
  });

  it("未知 requestId 结算 → 400 且不写任何行", async () => {
    const app = makeApp({ findFirst: () => null });
    const res = (await handler?.(
      makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "tokens", requestId: RID, input: 1 } }),
    )) as { status: number; data: Usage };
    expect(res.status).toBe(400);
    expect(String(res.data.error)).toContain("未知的请求标识");
    expect(app.queries).toHaveLength(0);
  });

  it("日账本日期取请求行的 date（跨零点结算不写第二天）", async () => {
    const { app } = await settle({ input: 5, output: 5 }, { request: requestRow({ date: "2026-12-03" }) });
    const upserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(upserts).toHaveLength(2);
    expect(upserts.every((q) => q.params.d === "2026-12-03")).toBe(true);
  });

  it("用量完整性三态与提前退出原因写进 settleStatus（unknown/partial 不伪装成零消耗）", async () => {
    const unknown = await settle({ input: 0, output: 0, status: "error", usageState: "unknown" });
    const claimUnknown = unknown.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claimUnknown?.params.st)).toBe("error|usage=unknown");

    const partial = await settle({ input: 12, output: 3, status: "error", usageState: "partial" });
    const claimPartial = partial.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claimPartial?.params.st)).toBe("error|usage=partial");

    const early = await settle({
      input: 0, output: 0, status: "error", usageState: "complete", reason: "history_read_failed",
    });
    const claimEarly = early.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claimEarly?.params.st)).toBe("error|history_read_failed");
  });

  it("旧字段 usageKnown=false 兼容映射为 unknown", async () => {
    const legacy = await settle({ input: 0, output: 0, status: "error", usageKnown: false });
    const claim = legacy.app.queries.find((q) => q.sql.includes("SET state = 'settled'"));
    expect(String(claim?.params.st)).toBe("error|usage=unknown");
  });

  it("失败与中断分别计入 errorCount / abortedCount，并累加首 token 用时", async () => {
    const rows = [
      requestRow({ requestId: "req-error-01" }),
      requestRow({ requestId: "req-abort-01" }),
      requestRow({ requestId: "req-done-001" }),
    ];
    let index = 0;
    const app = makeApp({
      findFirst: (coll, _filter, params) => {
        if (coll === "agent_usage_requests") {
          void params;
          return rows[index] ?? rows[rows.length - 1];
        }
        return usageRow("user_a1", 1);
      },
    });
    const run = (body: Record<string, unknown>) =>
      handler?.(makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "tokens", ...body } }));
    await run({ requestId: "req-error-01", input: 10, output: 0, status: "error", firstTokenMs: 1200 });
    index = 1;
    await run({ requestId: "req-abort-01", input: 10, output: 0, status: "aborted", firstTokenMs: 0 });
    index = 2;
    await run({ requestId: "req-done-001", input: 10, output: 0, status: "done", firstTokenMs: 800 });

    const upserts = app.queries.filter((q) => q.sql.startsWith("INSERT INTO agent_usage_daily"));
    expect(upserts).toHaveLength(6);
    const perTurn = [upserts.slice(0, 2), upserts.slice(2, 4), upserts.slice(4, 6)];
    expect(perTurn.map((pair) => pair.map((q) => q.params.err))).toEqual([[1, 1], [0, 0], [0, 0]]);
    expect(perTurn.map((pair) => pair.map((q) => q.params.abort))).toEqual([[0, 0], [1, 1], [0, 0]]);
    expect(perTurn.map((pair) => pair.map((q) => q.params.ftm))).toEqual([[1200, 1200], [0, 0], [800, 800]]);
  });

  it("未知 action 返回 400", async () => {
    const app = makeApp();
    const res = (await handler?.(
      makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "reset", requestId: RID } }),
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
    app = appWith({ counts: { user: 1, global: 1 } }),
    auth = authOf({}, { id: "user_a1" }),
  ) =>
    h(makeRouteEvent({ app, auth, body: { action: "consume", requestId: RID }, headers })) as {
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

  it("本地开关 LEMO_INTERNAL_ALLOW_OPEN=1 → 未配置 secret 时放行", () => {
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
      app, auth: authOf({}, { id: "user_a1" }), body: { action: "tokens", requestId: RID, input: 1, output: 1 },
    })) as { status: number };
    expect(res.status).toBe(401);
    expect(app.queries).toHaveLength(0);
  });
});

/**
 * 2026-12-14 费用控制：`summary` 只读当日聚合，供 web 侧估算人民币费用。
 * 它不需要 requestId（不是一次提问），但仍要求登录 + 内部凭证。
 */
describe("费用汇总 summary", () => {
  it("返回当日 input/output/requests 聚合，且 SQL 按日期过滤", async () => {
    const app = makeApp({
      queryAll: (sql) =>
        sql.includes("SUM(inputTokens)") ? [{ inputTokens: 120, outputTokens: 40, requests: 3 }] : [],
    });
    const res = (await handler?.(
      makeRouteEvent({ app, auth: authOf({}, { id: "user_a1" }), body: { action: "summary" } }),
    )) as { status: number; data: { ok: boolean; date: string; inputTokens: number; outputTokens: number; requests: number } };

    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, inputTokens: 120, outputTokens: 40, requests: 3 });
    expect(res.data.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(app.queries[0].sql).toContain("WHERE date = {:d}");
    expect(app.queries[0].params.d).toBe(res.data.date);
  });

  it("未登录 401（summary 也不能匿名读全站用量）", async () => {
    const res = (await handler?.(
      makeRouteEvent({ app: makeApp(), auth: null, body: { action: "summary" } }),
    )) as { status: number };
    expect(res.status).toBe(401);
  });
});
