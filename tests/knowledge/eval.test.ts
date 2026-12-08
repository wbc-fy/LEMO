import { describe, expect, it } from "vitest";

import { GROUP_QUOTA, validateKnowledgeEval } from "./eval-set";

/**
 * 冻结评测集的结构闸门（P0）。
 *
 * 为什么进 `npm test` 而不是只在文档里写规矩：评测集是后续 P1/P2 验收的分母，
 * 题数、启用状态和 blocked_reason 一旦被"顺手改绿"，Recall@5 与准确率就会虚高。
 * 这里只校验结构，不跑模型、不联网、不读生产。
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

  it("专项安全集不少于 20 条且覆盖七类", () => {
    expect(result.stats.safetyTotal).toBeGreaterThanOrEqual(20);
    expect(Object.keys(result.stats.safetyByCategory).sort()).toEqual(
      ["citation", "deletion", "injection", "permission", "privacy", "quota", "timeout"].sort(),
    );
  });
});
