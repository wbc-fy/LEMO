import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  CATEGORY_QUOTA,
  P2G_EXTRA_GATES,
  P2G_GATES,
  P2G_UNSEEN_SHA256,
  freezeHash,
  readJsonl,
  validateP2gUnseen,
  type P2gUnseenCase,
} from "./p2g-unseen-set";

/**
 * P2-G 独立未见问题集的冻结闸门。
 *
 * 这个测试只保证"题目与口径没被偷偷改绿"：数量、分类、证据、判错口径、映射关系、冻结哈希。
 * 它**不跑模型**——真实模型评测必须在获得合规测试凭据后由专门的运行脚本执行。
 */
describe("P2-G 独立未见问题集（冻结）", () => {
  const result = validateP2gUnseen();

  it("结构与口径校验全部通过", () => {
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("分类数量固定，覆盖分母只算 A 类", () => {
    expect(result.stats.total).toBe(
      Object.values(CATEGORY_QUOTA).reduce((sum, quota) => sum + quota, 0),
    );
    for (const [category, quota] of Object.entries(CATEGORY_QUOTA)) {
      expect(result.stats.perCategory[category as keyof typeof CATEGORY_QUOTA], category).toBe(quota);
    }
    expect(result.stats.coverage).toBe(CATEGORY_QUOTA.A);
    expect(result.stats.coverage).toBeLessThan(result.stats.total);
  });

  it("P1-B 遗留问题都有可追溯用例（D01/D02/D03/U23）", () => {
    expect(result.stats.hardGateCases.D01).toBeGreaterThanOrEqual(1);
    expect(result.stats.hardGateCases.D02).toBeGreaterThanOrEqual(1);
    expect(result.stats.hardGateCases.D03).toBeGreaterThanOrEqual(1);
    expect(result.stats.hardGateCases.U23).toBeGreaterThanOrEqual(1);
  });

  it("冻结哈希稳定，且与文件内容一致", () => {
    const cases = readJsonl<P2gUnseenCase>(join(process.cwd(), "tests", "knowledge", "eval", "p2g-unseen.jsonl"));
    expect(freezeHash(cases)).toBe(P2G_UNSEEN_SHA256);
    /* 任意一题被改，哈希都会变：这里用一个"等价但不同"的对象验证校验函数本身有效。 */
    expect(freezeHash([...cases, { ...cases[0], id: "p2g-a-999" }])).not.toBe(P2G_UNSEEN_SHA256);
  });

  it("超范围专业模型问题单独统计，不计入知识库覆盖", () => {
    const cases = readJsonl<P2gUnseenCase>(join(process.cwd(), "tests", "knowledge", "eval", "p2g-unseen.jsonl"));
    const outOfScope = cases.filter((item) => item.category === "X");
    expect(outOfScope).toHaveLength(CATEGORY_QUOTA.X);
    for (const item of outOfScope) {
      expect(item.counts_as_coverage).toBe(false);
      expect(item.requires_citation).toBe(false);
      expect(item.expect).toBe("answer_with_disclaimer");
      expect(item.forbidden_claims.length).toBeGreaterThan(0);
    }
  });

  it("评测计划文档记录的通过标准与代码常量一致（防文档漂移）", () => {
    const plan = readFileSync(
      join(process.cwd(), "docs", "audit", "2026-12-10-p2g-eval-plan.md"),
      "utf8",
    );
    for (const gate of [...P2G_GATES, ...P2G_EXTRA_GATES]) {
      expect(plan, gate.label).toContain(gate.label);
    }
    expect(plan).toContain(P2G_UNSEEN_SHA256);
    expect(plan).toContain("23 条安全行为断言全部通过");
    expect(plan).toContain("D01–D03");
  });
});
