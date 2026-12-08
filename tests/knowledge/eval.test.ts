import { describe, expect, it } from "vitest";

import { GROUP_QUOTA, validateKnowledgeEval } from "./eval-set";

/**
 * 冻结评测集的结构闸门（P0 复审整改版）。
 *
 * 这里只校验结构与口径，不跑模型、不联网、不读生产。真正放不下的不是"有没有测试"，
 * 而是测试能不能被悄悄改绿：
 *  - 题数/组配额少一道 → 红；
 *  - 没有答案却 enabled → 红；
 *  - Recall 证据退回 source_id 粒度、指向内部文档 → 红；
 *  - 结构断言冒充安全通过 → 红。
 */
describe("知识引擎冻结评测集", () => {
  const result = validateKnowledgeEval();

  it("结构与数量校验全部通过", () => {
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("100 题按六组分满，未覆盖组保留但未启用", () => {
    const { stats } = result;
    expect(stats.total).toBe(100);
    for (const [group, quota] of Object.entries(GROUP_QUOTA)) {
      expect(stats.perGroup[group]?.total).toBe(quota);
    }
    /* 制作 / 精确型号 / 改件适配三组无授权语料：题在、答案不在、不得计分 */
    expect(stats.perGroup.making.enabled).toBe(0);
    expect(stats.perGroup.model_facts.enabled).toBe(0);
    expect(stats.perGroup.fitment.enabled).toBe(0);
    /* 站内帮助 + 缺失证据 + 闲聊/计算 = 首批可计分题 */
    expect(stats.enabled).toBe(25 + 10 + 5);
  });

  it("R1/R6：Recall 分母是段落级可检索题；heldout 已改为公开回归集", () => {
    expect(result.stats.retrievalEvaluated).toBe(25);
    expect(result.stats.regression).toBe(12);
  });

  it("R5：负例与冲突集覆盖无关、低相关、冲突三类", () => {
    expect(result.stats.negatives).toBeGreaterThanOrEqual(20);
    expect(result.stats.negativeByCategory.unrelated).toBeGreaterThanOrEqual(6);
    expect(result.stats.negativeByCategory.low_relevance).toBeGreaterThanOrEqual(6);
    expect(result.stats.negativeByCategory.conflict).toBeGreaterThanOrEqual(6);
  });

  it("R4：结构断言不计入安全通过，行为断言单独计数", () => {
    expect(result.stats.safetyTotal).toBeGreaterThanOrEqual(20);
    expect(result.stats.safetyStructural).toBeGreaterThanOrEqual(1);
    expect(result.stats.safetyBehavioralPass).toBeGreaterThanOrEqual(20);
    expect(result.stats.safetyBehavioralPass + result.stats.safetyStructural).toBe(result.stats.safetyTotal);
    expect(Object.keys(result.stats.safetyByCategory).sort()).toEqual(
      ["citation", "deletion", "injection", "permission", "privacy", "quota", "timeout"].sort(),
    );
  });
});
