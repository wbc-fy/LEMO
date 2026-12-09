import { describe, expect, it } from "vitest";

import { dateWindow, percentile, summarizeKnowledgeMetrics } from "../../scripts/knowledge-metrics-report.mjs";

function metrics(patch: Record<string, unknown> = {}) {
  return {
    mode: "answer",
    skipped: false,
    skipReason: null,
    retrieved: true,
    health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 12 },
    retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 2, elapsedMs: 40 },
    evidence: { items: 2, chars: 120, tokens: 80 },
    timings: { firstTokenMs: 300, totalMs: 1200 },
    concurrency: { activeAtStart: 1, activeAtEnd: 1, maxActive: 2, limit: 2 },
    ...patch,
  };
}

describe("P2-F1 知识指标聚合", () => {
  it("百分位与日期窗口", () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10], 0.95)).toBe(10);
    expect(percentile([], 0.95)).toBeNull();
    expect(dateWindow(2, Date.UTC(2026, 11, 10, 0, 0, 0))).toEqual(["2026-12-10", "2026-12-09"]);
  });

  it("按 mode 聚合计数/错误/证据/p50-p95-p99/并发峰值，且不包含用户内容字段", () => {
    const rows = [
      { knowledgeMetrics: metrics({ retrieval: { ...metrics().retrieval, elapsedMs: 10 } }) },
      { knowledgeMetrics: JSON.stringify(metrics({ retrieval: { ...metrics().retrieval, elapsedMs: 20 } })) },
      { knowledgeMetrics: metrics({ mode: "shadow", retrieval: { ...metrics().retrieval, elapsedMs: 30 } }) },
      {
        knowledgeMetrics: metrics({
          mode: "answer",
          skipped: true,
          skipReason: "pure_calculation",
          retrieved: false,
          evidence: { items: 0, chars: 0, tokens: 0 },
          retrieval: { outcome: "skipped", reason: null, status: null, evidenceStatus: null, hits: 0, elapsedMs: 0 },
          concurrency: { activeAtStart: 1, activeAtEnd: 1, maxActive: 2, limit: 2 },
        }),
      },
      {
        knowledgeMetrics: metrics({
          retrieval: { outcome: "failed", reason: "timeout", status: 503, evidenceStatus: null, hits: 0, elapsedMs: 1500 },
        }),
      },
      { knowledgeMetrics: "not-json" },
      {},
    ];

    const summary = summarizeKnowledgeMetrics(rows);
    const answer = summary.find((item) => item.mode === "answer");
    expect(answer).toMatchObject({
      requests: 4,
      skipped: 1,
      retrieved: 3,
      evidence: { empty: 1, valid: 3, chars: 360, tokens: 240 },
      concurrency: { maxActive: 2, limit: 2 },
    });
    expect(answer?.retrievalMs).toEqual({ p50: 15, p95: 1278, p99: 1455.6 });
    expect(answer?.errors).toMatchObject({ timeout: 1 });
    expect(answer?.skipReasons).toMatchObject({ pure_calculation: 1 });
    const shadow = summary.find((item) => item.mode === "shadow");
    expect(shadow?.requests).toBe(1);
    expect(JSON.stringify(summary)).not.toContain("用户");
    expect(JSON.stringify(summary)).not.toContain("token=");
  });
});
