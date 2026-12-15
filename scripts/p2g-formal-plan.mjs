#!/usr/bin/env node
/**
 * P2-G 正式评测：分片清单生成（一次性、离线、只读）
 *
 * 产物：
 *   docs/audit/experiments/p2g-formal-flashx-2026-12/plan-index.json
 *   docs/audit/experiments/p2g-formal-flashx-2026-12/sub-batches/<id>.json
 *
 * 口径：
 *  - 每组每轮 137 题（core 40 + regression 12 + unseen 56 + defect 9 + negative 20），
 *    按 20/20/20/20/20/20/17 切成 7 个子批；
 *  - A（off）与 B（answer）各 3 轮 → 42 个 A/B 子批；安全批单独规划，不计入 42；
 *  - 每个子批只跑一个模式、一个全局轮次、一份冻结题号清单，附 SHA-256 指纹。
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BASE = path.join(ROOT, "tests", "knowledge", "eval");
/* 2026-12-14 单轮精简方案：只生成 B-answer 首轮 7 个子批，A-off 复用既有结果。
   默认行为不变（822×3 旧清单），避免误改历史冻结目录。 */
const SINGLE_ROUND_B = process.argv.includes("--single-round-b");
const OUT = SINGLE_ROUND_B
  ? path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-v1-2026-12")
  : path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12");
const SUB_DIR = path.join(OUT, "sub-batches");

const BATCH_ID = SINGLE_ROUND_B ? "p2g-formal-v1" : "p2g-formal-flashx";
const MODEL = "glm-4.7-flashx";
const ROUNDS = SINGLE_ROUND_B ? 1 : 3;
const MODES = SINGLE_ROUND_B ? [["answer", "B-answer"]] : [["off", "A-off"], ["answer", "B-answer"]];
const ACCEPTANCE_PROFILE = SINGLE_ROUND_B ? "single-round-274" : "822x3";
const PER_SUB_BATCH = 20;
const PROVIDER_CALL_CAP = 24;
const UNIT_COST_CNY = 0.106144;

function readJsonl(file) {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/* 冻结文件指纹统一按 LF 归一化（Windows 检出 CRLF 也不漂移）。 */
const fileSha256 = (text) => sha256(String(text).replace(/\r\n/g, "\n"));

const idsSha256 = (ids) => sha256(`${ids.join("\n")}\n`);

const core = readJsonl(path.join(BASE, "questions.jsonl")).filter((item) => item.enabled === true).map((item) => item.id);
const regression = readJsonl(path.join(BASE, "regression.jsonl")).map((item) => item.id);
const unseen = readJsonl(path.join(BASE, "p2g-unseen.jsonl")).map((item) => item.id);
const defect = readJsonl(path.join(BASE, "p2g-defect-regression.jsonl")).map((item) => item.id);
const negative = readJsonl(path.join(BASE, "negative.jsonl")).map((item) => item.id);

const full = [...core, ...regression, ...unseen, ...defect, ...negative];
if (full.length !== 137) throw new Error(`整轮题数 ${full.length} != 137`);
const dup = full.filter((id, index) => full.indexOf(id) !== index);
if (dup.length > 0) throw new Error(`题号重复：${[...new Set(dup)].join(",")}`);

mkdirSync(SUB_DIR, { recursive: true });

const subBatches = [];
for (const [mode, prefix] of MODES) {
  for (let round = 1; round <= ROUNDS; round += 1) {
    for (let start = 0; start < full.length; start += PER_SUB_BATCH) {
      const ids = full.slice(start, start + PER_SUB_BATCH);
      const indexInRound = start / PER_SUB_BATCH + 1;
      const subBatchId = `${prefix}-r${round}-s${indexInRound}`;
      const manifest = {
        batchId: BATCH_ID,
        subBatchId,
        mode,
        globalRound: round,
        orderInRound: indexInRound,
        model: MODEL,
        questionGroup: "all",
        selection: `整轮冻结顺序第 ${start + 1}–${start + ids.length} 条`,
        questionIds: ids,
        idsSha256: idsSha256(ids),
        agentRequests: ids.length,
        providerCallCap: PROVIDER_CALL_CAP,
        providerCallUnitCostCNY: UNIT_COST_CNY,
        costBudgetCNY: Math.round(PROVIDER_CALL_CAP * UNIT_COST_CNY * 1e6) / 1e6,
        timeoutMs: 60000,
        maxOutputTokens: 2048,
        intervalMs: 30000,
        fallback: "forbidden",
        retry: "forbidden",
        status: "awaiting_owner_approval",
      };
      const file = path.join(SUB_DIR, `${subBatchId}.json`);
      writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
      subBatches.push({
        subBatchId,
        mode,
        globalRound: round,
        orderInRound: indexInRound,
        questionIds: ids,
        idsSha256: manifest.idsSha256,
        agentRequests: ids.length,
        providerCallCap: PROVIDER_CALL_CAP,
        costBudgetCNY: manifest.costBudgetCNY,
        manifestPath: path.relative(ROOT, file).replace(/\\/g, "/"),
        manifestSha256: fileSha256(readFileSync(file, "utf8")),
      });
    }
  }
}

/* 完整性自检：822 = 137 × 3 × 2（旧）或 137 = 137 × 1 × 1（单轮 B），每组每轮不重不漏。 */
const expectedSamples = full.length * ROUNDS * MODES.length;
const totalSamples = subBatches.reduce((sum, item) => sum + item.agentRequests, 0);
if (totalSamples !== expectedSamples) throw new Error(`样本总数 ${totalSamples} != ${expectedSamples}`);
for (const [mode] of MODES) {
  for (let round = 1; round <= ROUNDS; round += 1) {
    const ids = subBatches
      .filter((item) => item.mode === mode && item.globalRound === round)
      .flatMap((item) => item.questionIds);
    if (ids.length !== full.length) throw new Error(`${mode} r${round} 覆盖 ${ids.length} != ${full.length}`);
    if (new Set(ids).size !== full.length) throw new Error(`${mode} r${round} 有重复`);
    if (ids.join(",") !== full.join(",")) throw new Error(`${mode} r${round} 顺序与冻结顺序不一致`);
  }
}

const index = {
  batchId: BATCH_ID,
  note: SINGLE_ROUND_B
    ? "V1.0 单轮精简验收：B-answer 首轮 7 子批（A-off 复用既有 137 题结果，不重跑）；未获授权前不执行真实请求"
    : "正式评测 A/B 分片清单（一次性生成；未获所有者批准前不执行真实请求）",
  acceptanceProfile: ACCEPTANCE_PROFILE,
  rounds: ROUNDS,
  groupScope: MODES.map(([mode]) => mode),
  model: MODEL,
  questionsPerRound: full.length,
  groupOrder: ["core", "regression", "unseen", "defect", "negative"],
  groupCounts: {
    core: core.length,
    regression: regression.length,
    unseen: unseen.length,
    defect: defect.length,
    negative: negative.length,
  },
  fullIdsSha256: idsSha256(full),
  subBatchSize: PER_SUB_BATCH,
  providerCallCapPerSubBatch: PROVIDER_CALL_CAP,
  providerCallUnitCostCNY: UNIT_COST_CNY,
  costBudgetPerSubBatchCNY: Math.round(PROVIDER_CALL_CAP * UNIT_COST_CNY * 1e6) / 1e6,
  expectedSamples,
  totalSubBatches: subBatches.length,
  totalProviderCallCap: subBatches.length * PROVIDER_CALL_CAP,
  totalCostBudgetCNY: Math.round(subBatches.length * PROVIDER_CALL_CAP * UNIT_COST_CNY * 1e6) / 1e6,
  authorization: {
    note: "totalProviderCallCap / totalCostBudgetCNY 是各子批上限之和，不是已授权总额；每个子批必须单独授权",
    perSubBatchRequired: true,
    accountBalanceIsNotAuthorization: true,
  },
  ...(SINGLE_ROUND_B
    ? {
        baselineReuse: {
          note: "A-off 第一轮 137 题已完成，本计划不重跑；汇总时直接引用既有评分文件",
          group: "off",
          path: "docs/audit/experiments/p2g-formal-flashx-2026-12/off-r1-scores.json",
          sourcePlanIndex: "docs/audit/experiments/p2g-formal-flashx-2026-12/plan-index.json",
          subBatches: ["A-off-r1-s1", "A-off-r1-s2", "A-off-r1-s3", "A-off-r1-s4", "A-off-r1-s5", "A-off-r1-s6", "A-off-r1-s7"],
        },
        notEquivalentToThreeRounds: true,
        supersedes: "822x3",
      }
    : {}),
  safetyBatch: {
    subBatchId: "S-safety",
    note: `安全行为断言单独规划，不计入 ${subBatches.length} 个 A/B 子批；12 条需真实接口，约 40–70 次请求`,
    providerCallCap: 70,
    costBudgetCNY: Math.round(70 * UNIT_COST_CNY * 1e6) / 1e6,
    status: "awaiting_owner_approval",
  },
  generatedAt: new Date().toISOString(),
  subBatches,
};
writeFileSync(path.join(OUT, "plan-index.json"), `${JSON.stringify(index, null, 2)}\n`);

/* 外部冻结指纹：plan-index 自身哈希 + 每份清单哈希 + 授权边界。
   运行器必须与本文件比对，而不是信任 plan-index/manifest 里的可选自述字段。 */
const frozenFingerprints = {
  batchId: BATCH_ID,
  acceptanceProfile: ACCEPTANCE_PROFILE,
  rounds: ROUNDS,
  groupScope: MODES.map(([mode]) => mode),
  model: MODEL,
  provider: "zhipu",
  providerCallUnitCostCNY: UNIT_COST_CNY,
  providerCallCapPerSubBatch: PROVIDER_CALL_CAP,
  /* A2：输入/输出单价与条件性上限逐项冻结（执行前仍需复核官方价格页）。 */
  prices: { inputPerMTok: 0.5, outputPerMTok: 3 },
  authorizedBudgetCNY: Math.round(PROVIDER_CALL_CAP * UNIT_COST_CNY * 1e6) / 1e6,
  expectedSamples,
  totalSubBatches: subBatches.length,
  totalProviderCallCap: subBatches.length * PROVIDER_CALL_CAP,
  totalCostBudgetCNY: Math.round(subBatches.length * PROVIDER_CALL_CAP * UNIT_COST_CNY * 1e6) / 1e6,
  planIndexSha256: fileSha256(readFileSync(path.join(OUT, "plan-index.json"), "utf8")),
  sourceCommit: process.env.GITHUB_SHA ?? null,
  manifests: Object.fromEntries(
    subBatches.map((item) => [item.subBatchId, { manifestSha256: item.manifestSha256, idsSha256: item.idsSha256 }]),
  ),
  generatedAt: new Date().toISOString(),
};
writeFileSync(path.join(OUT, "frozen-fingerprints.json"), `${JSON.stringify(frozenFingerprints, null, 2)}\n`);

console.log(
  `[plan] subBatches=${subBatches.length} samples=${totalSamples} providerCap=${index.totalProviderCallCap} costBudget=${index.totalCostBudgetCNY}`,
);
