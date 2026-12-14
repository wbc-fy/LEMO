import { describe, expect, it } from "vitest";

import { dateWindow, percentile, summarizeKnowledgeMetrics } from "../../scripts/knowledge-metrics-report.mjs";
import { sanitizeKnowledgeMetrics } from "../../src/lib/knowledge/metrics";

function metrics(patch: Record<string, unknown> = {}) {
  return {
    mode: "answer",
    retrievalState: "started",
    skipped: false,
    skipReason: null,
    retrieved: true,
    health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 12 },
    retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 2, elapsedMs: 40 },
    evidence: {
      candidates: { items: 2, chars: 120, tokens: 80 },
      injected: { items: 1, chars: 60, tokens: 40 },
    },
    timings: { firstTokenMs: 300, knowledgeTurnMs: 55, totalMs: 1200 },
    concurrency: {
      activeAtStart: 1,
      activeAtEnd: 1,
      maxActive: 2,
      maxActiveSince: "2026-12-10T02:00:00.000Z",
      processStartedAt: "2026-12-10T01:00:00.000Z",
      limit: 2,
      scope: "process_since_start",
    },
    ...patch,
  };
}

describe("P2-G 引用与 Provider 分阶段指标", () => {
  const citations = {
    injected: 2,
    raw: 2,
    styled: 2,
    legal: 1,
    legalOccurrences: 2,
    invalid: 0,
    dropped: 0,
    unused: 1,
    emittedSources: 1,
    eventSent: true,
  };
  const providerTimings = [
    {
      stage: "done",
      httpStatus: 200,
      requestStartedAt: "2026-12-11T02:00:00.000Z",
      headersMs: 120,
      firstSseDataMs: 180,
      firstTextMs: 300,
      endedMs: 900,
      doneMs: 900,
      aborted: false,
      errorKind: null,
    },
  ];

  it("合法引用计数与 Provider 耗时可通过清洗并保留", () => {
    const cleaned = sanitizeKnowledgeMetrics(metrics({ citations, providerTimings }));
    expect(cleaned?.citations).toEqual(citations);
    expect(cleaned?.providerTimings).toEqual(providerTimings);
  });

  it("eventSent 与来源数不一致、非法阶段 → 拒绝整条指标", () => {
    expect(
      sanitizeKnowledgeMetrics(metrics({ citations: { ...citations, eventSent: false } })),
    ).toBeNull();
    expect(
      sanitizeKnowledgeMetrics(metrics({ providerTimings: [{ ...providerTimings[0], stage: "made_up" }] })),
    ).toBeNull();
  });

  it("旧指标没有新字段仍然可用", () => {
    expect(sanitizeKnowledgeMetrics(metrics())).not.toBeNull();
  });

  it("citationMissing 只允许出现在“有注入证据、但没合法引用”的情况", () => {
    const missing = {
      ...citations,
      injected: 2,
      raw: 0,
      styled: 0,
      legal: 0,
      legalOccurrences: 0,
      invalid: 0,
      dropped: 0,
      unused: 2,
      emittedSources: 0,
      eventSent: false,
      citationMissing: true,
    };
    expect(sanitizeKnowledgeMetrics(metrics({ citations: missing }))?.citations).toMatchObject({
      injected: 2,
      legal: 0,
      citationMissing: true,
    });
    // 有合法引用时不能标缺失
    expect(
      sanitizeKnowledgeMetrics(
        metrics({ citations: { ...missing, legal: 1, legalOccurrences: 1, styled: 1, emittedSources: 1, eventSent: true } }),
      ),
    ).toBeNull();
    // 没有注入证据时也不该标缺失
    expect(
      sanitizeKnowledgeMetrics(metrics({ citations: { ...missing, injected: 0, unused: 0 } })),
    ).toBeNull();
    // 显式 false 是允许的（旧口径兼容），且非布尔值拒绝
    expect(sanitizeKnowledgeMetrics(metrics({ citations: { ...citations, citationMissing: false } }))).not.toBeNull();
    expect(
      sanitizeKnowledgeMetrics(
        metrics({ citations: { ...citations, citationMissing: "true" as unknown as boolean } }),
      ),
    ).toBeNull();
  });
});

describe("P2-F1 / R1 知识指标聚合", () => {
  it("百分位与日期窗口", () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10], 0.95)).toBe(10);
    expect(percentile([], 0.95)).toBeNull();
    expect(dateWindow(2, Date.UTC(2026, 11, 10, 0, 0, 0))).toEqual(["2026-12-10", "2026-12-09"]);
  });

  it("S3 ISO 完整格式：必须带秒与时区，日期必须真实存在", () => {
    const base = metrics();
    const withSince = (value: string) => ({
      ...base,
      concurrency: { ...base.concurrency, processStartedAt: value },
    });
    for (const good of [
      "2026-12-10T01:00:00Z",
      "2026-12-10T01:00:00.123Z",
      "2026-12-10T09:00:00+08:00",
      "2028-02-29T00:00:00Z",
      "2026-12-31T23:59:59-05:00",
    ]) {
      expect(sanitizeKnowledgeMetrics(withSince(good)), good).not.toBeNull();
    }
    for (const bad of [
      "2026-12-10T01:00:00", // 缺时区
      "2026-12-10 01:00:00Z", // 空格分隔
      "2026-13-10T01:00:00Z", // 13 月
      "2026-02-30T01:00:00Z", // 2 月 30 日
      "2027-02-29T01:00:00Z", // 非闰年 2 月 29
      "2026-12-10T24:00:00Z", // 24 时
      "2026-12-10T01:60:00Z", // 60 分
      "2026-12-10T01:00:60Z", // 60 秒
      "2026-12-10T01:00:00+24:00", // 时区越界
      "2026-12-10T01:00:00.1234Z", // 小数秒超 3 位
      "26-12-10T01:00:00Z", // 年份两位
      "1969-12-31T23:59:59Z", // 年份过早
      "2026-12-10T01:00:00Zx", // 尾部垃圾
      "2026-12-10T01:00:00.Z", // 空小数秒
    ]) {
      expect(sanitizeKnowledgeMetrics(withSince(bad)), bad).toBeNull();
    }
  });

  it("S3 检索状态语义一致性：三态与 skipped/retrieved/health/evidence 必须自洽", () => {
    const base = metrics();
    const skipped = {
      ...base,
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
    expect(sanitizeKnowledgeMetrics(skipped)).not.toBeNull();
    expect(sanitizeKnowledgeMetrics({ ...skipped, health: { ...skipped.health, outcome: "ok" } })).toBeNull();
    expect(sanitizeKnowledgeMetrics({ ...skipped, skipReason: null })).toBeNull();
    expect(sanitizeKnowledgeMetrics({ ...skipped, retrieved: true })).toBeNull();

    const notStarted = {
      ...base,
      retrievalState: "not_started",
      skipped: false,
      skipReason: null,
      retrieved: false,
      health: { outcome: "index_mismatch", cached: false, networkCalls: 1, elapsedMs: 8 },
      retrieval: { outcome: "failed", reason: "unavailable", status: null, evidenceStatus: null, hits: 0, elapsedMs: 0 },
      evidence: {
        candidates: { items: 0, chars: 0, tokens: 0 },
        injected: { items: 0, chars: 0, tokens: 0 },
      },
    };
    expect(sanitizeKnowledgeMetrics(notStarted)).not.toBeNull();
    expect(sanitizeKnowledgeMetrics({ ...notStarted, health: { ...notStarted.health, outcome: "skipped" } })).toBeNull();
    expect(sanitizeKnowledgeMetrics({ ...notStarted, retrieval: { ...notStarted.retrieval, outcome: "ok" } })).toBeNull();

    /* 已发起但检索失败：不得留下证据计数 */
    const startedFailed = {
      ...base,
      retrieval: { outcome: "failed", reason: "unavailable", status: null, evidenceStatus: null, hits: 0, elapsedMs: 50 },
      evidence: {
        candidates: { items: 0, chars: 0, tokens: 0 },
        injected: { items: 0, chars: 0, tokens: 0 },
      },
    };
    expect(sanitizeKnowledgeMetrics(startedFailed)).not.toBeNull();
    expect(
      sanitizeKnowledgeMetrics({
        ...startedFailed,
        evidence: { candidates: { items: 1, chars: 10, tokens: 5 }, injected: { items: 0, chars: 0, tokens: 0 } },
      }),
    ).toBeNull();
  });

  it("S3 证据与耗时自洽：注入⊆候选⊆命中，子耗时不超父耗时", () => {
    const base = metrics();
    expect(
      sanitizeKnowledgeMetrics({
        ...base,
        evidence: { candidates: { items: 1, chars: 60, tokens: 40 }, injected: { items: 2, chars: 60, tokens: 40 } },
      }),
    ).toBeNull();
    expect(
      sanitizeKnowledgeMetrics({
        ...base,
        evidence: { candidates: { items: 2, chars: 60, tokens: 40 }, injected: { items: 1, chars: 90, tokens: 40 } },
      }),
    ).toBeNull();
    expect(
      sanitizeKnowledgeMetrics({
        ...base,
        retrieval: { ...base.retrieval, hits: 1 },
        evidence: { candidates: { items: 2, chars: 60, tokens: 40 }, injected: { items: 1, chars: 60, tokens: 40 } },
      }),
    ).toBeNull(); // 候选多于命中
    expect(
      sanitizeKnowledgeMetrics({
        ...base,
        mode: "shadow",
        evidence: { candidates: { items: 2, chars: 120, tokens: 80 }, injected: { items: 1, chars: 60, tokens: 40 } },
      }),
    ).toBeNull(); // shadow 不注入
    expect(
      sanitizeKnowledgeMetrics({
        ...base,
        evidence: { candidates: { items: 0, chars: 10, tokens: 0 }, injected: { items: 0, chars: 0, tokens: 0 } },
        retrieval: { ...base.retrieval, hits: 0, evidenceStatus: "insufficient" },
      }),
    ).toBeNull(); // 0 项却记了字符数
    expect(
      sanitizeKnowledgeMetrics({ ...base, health: { ...base.health, elapsedMs: 60 } }),
    ).toBeNull(); // 健康耗时超知识回合
    expect(
      sanitizeKnowledgeMetrics({ ...base, timings: { firstTokenMs: 300, knowledgeTurnMs: 200, totalMs: 150 } }),
    ).toBeNull(); // 回合耗时超整轮
    expect(
      sanitizeKnowledgeMetrics({
        ...base,
        concurrency: { ...base.concurrency, activeAtEnd: 3 },
      }),
    ).toBeNull(); // 并发末端超过峰值
  });

  it("严格校验全部字段值：枚举/范围/嵌套冒名/语义矛盾一律拒绝", () => {
    const valid = metrics();
    expect(sanitizeKnowledgeMetrics(valid)).not.toBeNull();

    const bad: [string, Record<string, unknown>][] = [
      ["top extra", { ...valid, note: "用户原文" }],
      ["health extra", { ...valid, health: { ...metrics().health, note: "用户原文" } }],
      ["health enum object", { ...valid, health: { ...metrics().health, outcome: { text: "用户原文" } } }],
      ["health negative", { ...valid, health: { ...metrics().health, elapsedMs: -1 } }],
      ["retrieval hits range", { ...valid, retrieval: { ...metrics().retrieval, hits: 11 } }],
      ["retrieval status range", { ...valid, retrieval: { ...metrics().retrieval, status: 99 } }],
      ["retrieval reason unknown", { ...valid, retrieval: { ...metrics().retrieval, reason: "用户原文" } }],
      ["evidence nested object", { ...valid, evidence: { ...metrics().evidence, candidates: { items: { v: 1 }, chars: 1, tokens: 1 } } }],
      ["timing negative", { ...valid, timings: { ...metrics().timings, totalMs: -1 } }],
      ["concurrency limit zero", { ...valid, concurrency: { ...metrics().concurrency, limit: 0 } }],
      ["concurrency scope wrong", { ...valid, concurrency: { ...metrics().concurrency, scope: "lifetime" } }],
      ["bad timestamp", { ...valid, concurrency: { ...metrics().concurrency, processStartedAt: "not-a-date" } }],
      ["skip reason free text", { ...valid, skipReason: "用户原文".repeat(30) }],
      ["state contradiction", { ...valid, retrievalState: "started", retrieved: false }],
      ["not_started contradiction", { ...valid, retrievalState: "not_started", retrieved: true }],
    ];
    for (const [label, value] of bad) {
      expect(sanitizeKnowledgeMetrics(value), label).toBeNull();
    }
    expect(sanitizeKnowledgeMetrics(null)).toBeNull();
    expect(sanitizeKnowledgeMetrics("text")).toBeNull();
    expect(sanitizeKnowledgeMetrics([])).toBeNull();
  });

  it("跳过/未检索/检索分类、候选/注入证据、样本与截断", () => {
    const rows = [
      { knowledgeMetrics: metrics({ retrieval: { ...metrics().retrieval, elapsedMs: 10 } }) },
      {
        knowledgeMetrics: JSON.stringify(
          metrics({
            retrieval: { ...metrics().retrieval, elapsedMs: 20 },
            timings: { firstTokenMs: 0, knowledgeTurnMs: 60, totalMs: 1100 },
          }),
        ),
      },
      {
        knowledgeMetrics: metrics({
          mode: "shadow",
          retrieval: { ...metrics().retrieval, elapsedMs: 30 },
          evidence: {
            candidates: { items: 2, chars: 120, tokens: 80 },
            injected: { items: 0, chars: 0, tokens: 0 },
          },
          timings: { firstTokenMs: 200, knowledgeTurnMs: 70, totalMs: 1000 },
        }),
      },
      {
        knowledgeMetrics: metrics({
          retrievalState: "skipped",
          skipped: true,
          skipReason: "pure_calculation",
          retrieved: false,
          evidence: {
            candidates: { items: 0, chars: 0, tokens: 0 },
            injected: { items: 0, chars: 0, tokens: 0 },
          },
          retrieval: { outcome: "skipped", reason: null, status: null, evidenceStatus: null, hits: 0, elapsedMs: 0 },
          timings: { firstTokenMs: 0, knowledgeTurnMs: 0, totalMs: 900 },
        }),
      },
      {
        knowledgeMetrics: metrics({
          retrievalState: "not_started",
          retrieved: false,
          evidence: {
            candidates: { items: 0, chars: 0, tokens: 0 },
            injected: { items: 0, chars: 0, tokens: 0 },
          },
          retrieval: { outcome: "failed", reason: "timeout", status: null, evidenceStatus: null, hits: 0, elapsedMs: 0 },
          timings: { firstTokenMs: 0, knowledgeTurnMs: 1500, totalMs: 1600 },
        }),
      },
      { knowledgeMetrics: "not-json" },
      {},
    ];

    const { groups, meta } = summarizeKnowledgeMetrics(rows, { truncated: true });
    const answer = groups.find((item) => item.mode === "answer");
    expect(answer).toMatchObject({
      requests: 4,
      retrieved: 2,
      skipped: 1,
      retrievalStates: { skipped: 1, not_started: 1, started: 2 },
      samples: { retrievalMs: 2, knowledgeTurnMs: 3, firstTokenMs: 1, noFirstToken: 3 },
      evidence: {
        candidates: { valid: 2, empty: 2 },
        injected: { valid: 2, empty: 2 },
      },
      concurrency: { maxActive: 2, limit: 2, scope: "process_since_start" },
    });
    // 只对实际检索样本做百分位：10/20（0/1500 不计入）
    expect(answer?.retrievalMs).toEqual({ samples: 2, p50: 15, p95: 19.5, p99: 19.9 });
    expect(answer?.firstTokenMs).toMatchObject({ samples: 1, noFirstToken: 3, p50: 300 });
    expect(answer?.errors).toMatchObject({ timeout: 1 });
    expect(answer?.skipReasons).toMatchObject({ pure_calculation: 1 });
    const shadow = groups.find((item) => item.mode === "shadow");
    expect(shadow?.evidence).toMatchObject({
      candidates: { valid: 1 },
      injected: { valid: 0, empty: 1 },
    });
    expect(meta).toEqual({ rows: 7, withMetrics: 5, missingMetrics: 1, invalidMetrics: 1, truncated: true });
    expect(JSON.stringify({ groups, meta })).not.toContain("用户");
  });
});
