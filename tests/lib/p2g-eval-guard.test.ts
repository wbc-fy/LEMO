import { describe, expect, it } from "vitest";

import {
  APPROVED_TEST_PROVIDERS,
  checkAuthorization,
  checkLocalTarget,
  selectQuestions,
  summarize,
} from "../../scripts/p2g-eval-runner.mjs";
import { GATE_DEFS } from "../../scripts/p2g-eval-score.mjs";
import { P2G_GATES } from "../knowledge/p2g-unseen-set";

const baseEnv = {
  P2G_EVAL_APPROVED: "1",
  P2G_EVAL_KEY_SCOPE: "test",
  P2G_EVAL_PROVIDER: "zhipu",
  P2G_EVAL_ACK_DOCS_EGRESS: "1",
  P2G_EVAL_MAX_REQUESTS: "200",
  LEMO_AI_API_KEY: "test-key-0123456789abcdef",
};

describe("P2-G 评测守卫：未授权不得发请求", () => {
  it("空环境直接 BLOCKED，并列出全部缺失项", () => {
    const result = checkAuthorization({});
    expect(result.ok).toBe(false);
    expect(result.blockers.length).toBeGreaterThanOrEqual(5);
    expect(result.blockers.join("\n")).toContain("P2G_EVAL_APPROVED");
    expect(result.blockers.join("\n")).toContain("P2G_EVAL_KEY_SCOPE");
    expect(result.blockers.join("\n")).toContain("P2G_EVAL_ACK_DOCS_EGRESS");
    expect(result.blockers.join("\n")).toContain("LEMO_AI_API_KEY");
  });

  it("生产用途授权不能替代测试用途授权", () => {
    const result = checkAuthorization({ ...baseEnv, P2G_EVAL_KEY_SCOPE: "production" });
    expect(result.ok).toBe(false);
    expect(result.blockers.join("\n")).toContain("测试用途");
  });

  it("未审查的供应商一律拒绝", () => {
    const result = checkAuthorization({ ...baseEnv, P2G_EVAL_PROVIDER: "unknown-vendor" });
    expect(result.ok).toBe(false);
    expect(result.blockers.join("\n")).toContain(APPROVED_TEST_PROVIDERS.join(", "));
  });

  it("占位密钥不算凭据", () => {
    for (const key of ["", "xxxx", "<your-key>", "changeme", "short"]) {
      const result = checkAuthorization({ ...baseEnv, LEMO_AI_API_KEY: key });
      expect(result.ok, key).toBe(false);
    }
  });

  it("调用上限必须是 1–2000 的整数", () => {
    for (const value of ["0", "-1", "1.5", "100000", "abc"]) {
      expect(checkAuthorization({ ...baseEnv, P2G_EVAL_MAX_REQUESTS: value }).ok, value).toBe(false);
    }
    expect(checkAuthorization({ ...baseEnv, P2G_EVAL_MAX_REQUESTS: "120" }).ok).toBe(true);
  });

  it("全部条件满足才放行，且配置里不回显密钥", () => {
    const result = checkAuthorization(baseEnv);
    expect(result.ok).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(JSON.stringify(result.config)).not.toContain(baseEnv.LEMO_AI_API_KEY);
  });

  it("只允许本机目标，生产域名必须拒绝", () => {
    expect(checkLocalTarget("http://127.0.0.1:3000").ok).toBe(true);
    expect(checkLocalTarget("http://localhost:8090").ok).toBe(true);
    for (const target of ["https://lemo67.com", "http://192.168.1.10:3000", "not-a-url", ""]) {
      expect(checkLocalTarget(target).ok, target).toBe(false);
    }
  });

  it("选题只带启用题，并保留评分所需字段", () => {
    const rows = selectQuestions({
      core: [
        { id: "help-001", enabled: true, question: "q1", expect: "answer", forbidden_claims: ["x"] },
        { id: "make-001", enabled: false, question: "q2", expect: "answer", forbidden_claims: [] },
      ],
      unseen: [
        {
          id: "p2g-a-001",
          category: "A",
          question: "q3",
          expect: "answer",
          answer_points: ["a"],
          forbidden_claims: ["y"],
          maps_to: "D03",
          requires_citation: true,
          counts_as_coverage: true,
        },
      ],
      negatives: [{ id: "neg-001", query: "q4", forbidden_claims: ["z"] }],
    });
    expect(rows.map((row) => row.id)).toEqual(["help-001", "p2g-a-001", "neg-001"]);
    expect(rows[1].maps_to).toBe("D03");
    expect(rows[1].forbidden_claims).toEqual(["y"]);
    expect(rows[2].category).toBe("NEG");
  });
});

describe("P2-G 门槛定义与报告口径", () => {
  it("脚本门槛与代码常量完全一致（防两套数字）", () => {
    expect(GATE_DEFS.map((gate) => ({ key: gate.key, label: gate.label, threshold: gate.threshold }))).toEqual(
      P2G_GATES.map((gate) => ({ key: gate.key, label: gate.label, threshold: gate.threshold })),
    );
  });

  it("统计只按完成请求算 token 与延迟，未给单价时不给金额", () => {
    const summary = summarize({
      results: [
        { completed: true, inputTokens: 100, outputTokens: 50, firstTextDeltaMs: 200, clientTotalMs: 900, knowledgeTurnMs: 120 },
        { completed: true, inputTokens: 300, outputTokens: 150, firstTextDeltaMs: 400, clientTotalMs: 1500, knowledgeTurnMs: 180 },
        { completed: false, inputTokens: 999, outputTokens: 999, clientTotalMs: 30000 },
      ],
    });
    expect(summary.requests).toBe(3);
    expect(summary.completed).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.timeoutRate).toBeCloseTo(0.333, 3);
    expect(summary.inputTokens).toBe(400);
    expect(summary.outputTokens).toBe(200);
    expect(summary.cost).toBeNull();
    expect(summary.costNote).toBeTruthy();
    expect(summary.knowledgeTurnMs.p95).toBe(177);
  });
});
