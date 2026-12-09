import { describe, expect, it } from "vitest";

import { dateWindow, percentile, summarizeKnowledgeMetrics } from "../../scripts/knowledge-metrics-report.mjs";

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
