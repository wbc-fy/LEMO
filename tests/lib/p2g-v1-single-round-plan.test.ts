import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/* 2026-12-14 单轮精简验收：B-answer 首轮 7 子批 / 137 样本。
   只做离线契约校验，不发起任何模型调用；A-off 复用旧批次，不在此重跑。 */

const ROOT = process.cwd();
const V1_DIR = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-v1-2026-12");
const OLD_DIR = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12");
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const fileSha = (text: string) => sha256(String(text).replace(/\r\n/g, "\n"));
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

const planRaw = readFileSync(path.join(V1_DIR, "plan-index.json"), "utf8");
const plan = JSON.parse(planRaw);
const fingerprints = readJson(path.join(V1_DIR, "frozen-fingerprints.json"));

describe("V1.0 single-round acceptance plan", () => {
  it("declares 274-profile, single round, answer-only scope", () => {
    expect(plan.acceptanceProfile).toBe("single-round-274");
    expect(plan.rounds).toBe(1);
    expect(plan.groupScope).toEqual(["answer"]);
    expect(plan.notEquivalentToThreeRounds).toBe(true);
    expect(plan.supersedes).toBe("822x3");
    expect(plan.expectedSamples).toBe(137);
    expect(plan.totalSubBatches).toBe(7);
    expect(plan.totalProviderCallCap).toBe(168);
    expect(plan.totalCostBudgetCNY).toBe(17.832192);
  });

  it("covers all 137 frozen questions once, in frozen order", () => {
    const ids = plan.subBatches.flatMap((item: any) => item.questionIds);
    expect(ids).toHaveLength(137);
    expect(new Set(ids).size).toBe(137);
    for (const item of plan.subBatches) {
      expect(item.mode).toBe("answer");
      expect(item.globalRound).toBe(1);
      expect(item.questionIds.length).toBeLessThanOrEqual(20);
      expect(sha256(`${item.questionIds.join("\n")}\n`)).toBe(item.idsSha256);
    }
    const core = readFileSync(path.join(ROOT, "tests", "knowledge", "eval", "questions.jsonl"), "utf8")
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line))
      .filter((item) => item.enabled === true)
      .map((item) => item.id);
    expect(ids.slice(0, core.length)).toEqual(core);
  });

  it("binds every manifest to the external fingerprints", () => {
    expect(fingerprints.acceptanceProfile).toBe("single-round-274");
    expect(fingerprints.rounds).toBe(1);
    expect(fingerprints.planIndexSha256).toBe(fileSha(planRaw));
    expect(fingerprints.expectedSamples).toBe(137);
    expect(fingerprints.totalSubBatches).toBe(7);
    for (const item of plan.subBatches) {
      const frozen = fingerprints.manifests[item.subBatchId];
      expect(frozen, item.subBatchId).toBeTruthy();
      expect(frozen.manifestSha256).toBe(item.manifestSha256);
      expect(frozen.idsSha256).toBe(item.idsSha256);
      const manifest = readJson(path.join(ROOT, item.manifestPath));
      expect(fileSha(readFileSync(path.join(ROOT, item.manifestPath), "utf8"))).toBe(item.manifestSha256);
      expect(manifest.acceptanceProfile ?? plan.acceptanceProfile).toBe("single-round-274");
      expect(manifest.status).toBe("awaiting_owner_approval");
    }
  });

  it("keeps the old 822x3 plan and the A-off reuse evidence", () => {
    const oldPlan = readJson(path.join(OLD_DIR, "plan-index.json"));
    expect(oldPlan.expectedSamples).toBe(822);
    expect(oldPlan.totalSubBatches).toBe(42);
    expect(oldPlan.rounds).toBe(3);
    expect(plan.baselineReuse.path).toBe(
      "docs/audit/experiments/p2g-formal-flashx-2026-12/off-r1-scores.json",
    );
    expect(() => readFileSync(path.join(ROOT, plan.baselineReuse.path), "utf8")).not.toThrow();
    expect(plan.baselineReuse.subBatches).toHaveLength(7);
  });
});
