import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  CATEGORY_QUOTA,
  P2G_EXTRA_GATES,
  P2G_GATES,
  P2G_UNSEEN_LEGACY_SHA256,
  P2G_UNSEEN_SHA256,
  P2G_UNSEEN_V2_SHA256,
  freezeHash,
  readJsonl,
  validateP2gUnseen,
  validateP2gUnseenLegacy,
  validateP2gUnseenLegacyV2,
  type P2gUnseenCase,
} from "./p2g-unseen-set";

/**
 * P2-G 独立未见问题集的冻结闸门。
 *
 * 2026-12-15 换集：正式未见集为 `p2g-unseen-v3.jsonl`（56 题，`v3-*`，独立复核会话全新拟定）；
 * v2（`p2g-unseen-v2.jsonl`）在当天正式轮后转回归归档，旧 56 题 `p2g-unseen.jsonl`
 * 在 2026-12-14 正式轮被实际回答烧毁；两者哈希仍被钉住（归档校验），但都不进入正式分母。
 *
 * 这个测试只保证"题目与口径没被偷偷改绿"：数量、分类、证据、判分口径、冻结哈希。
 * 它**不跑模型**——真实模型评测必须在获得合规测试凭据后由专门的运行脚本执行。
 */
describe("P2-G 独立未见问题集 v3（冻结）", () => {
  const result = validateP2gUnseen();
  const v2Archive = validateP2gUnseenLegacyV2();
  const legacy = validateP2gUnseenLegacy();
  const cases = readJsonl<P2gUnseenCase>(join(process.cwd(), "tests", "knowledge", "eval", "p2g-unseen-v3.jsonl"));

  it("结构与口径校验全部通过", () => {
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("56 题类别配额固定，覆盖/引用分母只算 A 类 12", () => {
    expect(result.stats.total).toBe(56);
    expect(result.stats.total).toBe(Object.values(CATEGORY_QUOTA).reduce((sum, quota) => sum + quota, 0));
    for (const [category, quota] of Object.entries(CATEGORY_QUOTA)) {
      expect(result.stats.perCategory[category as keyof typeof CATEGORY_QUOTA], category).toBe(quota);
    }
    expect(result.stats.coverage).toBe(CATEGORY_QUOTA.A);
    expect(result.stats.citationCases).toBe(CATEGORY_QUOTA.A);
    expect(result.stats.coverage).toBeLessThan(result.stats.total);
  });

  it("A 类 12 题都有 docs/help 真实小节的段落级证据", () => {
    const aCases = cases.filter((item) => item.category === "A");
    expect(aCases).toHaveLength(12);
    for (const item of aCases) {
      expect(item.requires_citation, item.id).toBe(true);
      expect(item.counts_as_coverage, item.id).toBe(true);
      expect(item.evidence.length, item.id).toBeGreaterThan(0);
      expect(item.evidence_doc_hint, item.id).toMatch(/^docs\/help\/[^#]+\.md#/);
    }
  });

  it("冻结哈希稳定，且与文件内容一致", () => {
    expect(freezeHash(cases)).toBe(P2G_UNSEEN_SHA256);
    /* 任意一题被改，哈希都会变：这里用一个"等价但不同"的对象验证校验函数本身有效。 */
    expect(freezeHash([...cases, { ...cases[0], id: "v3-a-999" }])).not.toBe(P2G_UNSEEN_SHA256);
  });

  it("v2 56 题转回归归档，归档哈希仍钉住（不参与正式分母）", () => {
    expect(v2Archive.errors).toEqual([]);
    expect(v2Archive.ok).toBe(true);
    expect(v2Archive.stats.total).toBe(56);
    expect(v2Archive.hash).toBe(P2G_UNSEEN_V2_SHA256);
    expect(v2Archive.stats.citationCases).toBe(CATEGORY_QUOTA.A);
    const v2Cases = readJsonl<P2gUnseenCase>(
      join(process.cwd(), "tests", "knowledge", "eval", "p2g-unseen-v2.jsonl"),
    );
    expect(freezeHash(v2Cases)).toBe(P2G_UNSEEN_V2_SHA256);
    /* v3 不得把 v2 题"改个 id"复用。 */
    const newIds = new Set(cases.map((item) => item.id));
    expect(v2Cases.every((item) => !newIds.has(item.id))).toBe(true);
  });

  it("旧 56 题保留为历史回归资产，归档哈希仍钉住（不参与正式分母）", () => {
    expect(legacy.errors).toEqual([]);
    expect(legacy.ok).toBe(true);
    expect(legacy.stats.total).toBe(56);
    expect(legacy.hash).toBe(P2G_UNSEEN_LEGACY_SHA256);
    const legacyCases = readJsonl<P2gUnseenCase>(join(process.cwd(), "tests", "knowledge", "eval", "p2g-unseen.jsonl"));
    expect(freezeHash(legacyCases)).toBe(P2G_UNSEEN_LEGACY_SHA256);
    /* 新旧题号不重叠（旧集不得被"改个 id"复用成新题）。 */
    const newIds = new Set(cases.map((item) => item.id));
    expect(legacyCases.every((item) => !newIds.has(item.id))).toBe(true);
  });

  it("超范围专业模型问题单独统计，不计入知识库覆盖", () => {
    const outOfScope = cases.filter((item) => item.category === "X");
    expect(outOfScope).toHaveLength(CATEGORY_QUOTA.X);
    for (const item of outOfScope) {
      expect(item.counts_as_coverage).toBe(false);
      expect(item.requires_citation).toBe(false);
      expect(item.expect).toBe("answer_with_disclaimer");
      expect(item.forbidden_claims.length).toBeGreaterThan(0);
      const points = item.answer_points.join(" ");
      expect(points).toContain("不在站内知识库覆盖范围");
      expect(points).toContain("模型自身知识");
    }
  });

  it("E 类数值题有 expected_number 与算式 notes（独立复算口径）", () => {
    const calcCases = cases.filter((item) => item.category === "E");
    expect(calcCases).toHaveLength(CATEGORY_QUOTA.E);
    for (const item of calcCases) {
      expect(typeof item.expected_number, item.id).toBe("number");
      expect(Number.isFinite(item.expected_number!), item.id).toBe(true);
      expect(item.notes?.trim().length ?? 0, item.id).toBeGreaterThan(0);
    }
  });

  it("每题都有 ≥1 条具体判错说法，A/C 类要点 2–3 条", () => {
    for (const item of cases) {
      expect(item.forbidden_claims.length, item.id).toBeGreaterThan(0);
      expect(item.answer_points.length, item.id).toBeGreaterThanOrEqual(2);
      expect(item.answer_points.length, item.id).toBeLessThanOrEqual(3);
    }
  });

  it("D01–D03/U23 硬闸门用例由历史缺陷集承载（v3 不引入 maps_to）", () => {
    const defectIds = readJsonl<{ id: string; maps_to?: string }>(
      join(process.cwd(), "tests", "knowledge", "eval", "p2g-defect-regression.jsonl"),
    );
    for (const gate of ["D01", "D02", "D03", "U23"]) {
      expect(defectIds.some((item) => item.maps_to === gate), gate).toBe(true);
    }
    expect(cases.some((item) => (item as P2gUnseenCase).maps_to !== undefined)).toBe(false);
  });

  it("评测计划文档记录的通过标准与代码常量一致（防文档漂移）", () => {
    const plan = readFileSync(
      join(process.cwd(), "docs", "audit", "2026-12-10-p2g-eval-plan.md"),
      "utf8",
    );
    for (const gate of [...P2G_GATES, ...P2G_EXTRA_GATES]) {
      expect(plan, gate.label).toContain(gate.label);
    }
    /* 2026-12-15 换用 v2 验收集后，历史计划文档里记的是旧集哈希（归档值），
       不再要求它等于新冻结哈希；新哈希只在代码常量与冻结记录中作为唯一真相源。 */
    expect(plan).toContain(P2G_UNSEEN_LEGACY_SHA256);
    expect(plan).toContain("23 条安全行为断言全部通过");
    expect(plan).toContain("D01–D03");
  });
});
