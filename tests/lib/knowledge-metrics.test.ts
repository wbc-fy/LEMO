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

describe("P2-F1 / R1 知识指标聚合", () => {
  it("百分位与日期窗口", () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10], 0.95)).toBe(10);
    expect(percentile([], 0.95)).toBeNull();
    expect(dateWindow(2, Date.UTC(2026, 11, 10, 0, 0, 0))).toEqual(["2026-12-10", "2026-12-09"]);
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
