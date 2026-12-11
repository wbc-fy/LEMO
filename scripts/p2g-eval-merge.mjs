#!/usr/bin/env node
/**
 * P2-G 正式评测：A/B 分片离线汇总（只读，不调用任何模型）
 *
 * 用法：
 *   node scripts/p2g-eval-merge.mjs --index <plan-index.json> --inputs <dir> --out-dir <dir>
 *
 * 校验：
 *  - 每个子批输入必须声明同一 `batchId`、`globalRound`、`knowledgeMode` 与清单指纹；
 *  - 模型 / 代码 HEAD / 生成参数 / 索引身份在所有子批间一致（身份漂移直接判失败）；
 *  - 822 个预期样本齐全、无重复、无遗漏、无非法轮次、无计划外题号；
 *  - 拒绝 fake provider / Smoke / 历史专项诊断结果（validationMode 必须 real 且非 toolValidationOnly）；
 *  - 原始实验 JSON 只读，不改写、不删除；未完成则输出 INCOMPLETE。
 *
 * 输出：`a-off.json` / `b-answer.json`，与 `scripts/p2g-eval-score.mjs` 的入参同构。
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const MAX_ROUNDS = 3;

function arg(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const indexPath = arg("--index");
const inputsDir = arg("--inputs");
const outDir = arg("--out-dir");
if (!indexPath || !inputsDir || !outDir) {
  console.error(
    "用法：node scripts/p2g-eval-merge.mjs --index <plan-index.json> --inputs <dir> --out-dir <dir>",
  );
  process.exit(2);
}

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const index = JSON.parse(readFileSync(indexPath, "utf8"));
const manifests = new Map(index.subBatches.map((item) => [item.subBatchId, item]));

const errors = [];
const files = readdirSync(inputsDir)
  .filter((name) => name.endsWith(".json") && name !== "plan-index.json")
  .map((name) => path.join(inputsDir, name));

const bySubBatch = new Map();
const provenance = [];
for (const file of files) {
  const raw = readFileSync(file, "utf8");
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (error) {
    errors.push(`无法解析 ${path.basename(file)}：${String(error?.message ?? error)}`);
    continue;
  }
  const planId = payload?.selection?.planId ?? null;
  if (!planId || !manifests.has(planId)) {
    /* 非正式分片的结果（Smoke / drill / 历史专项）不得混入 */
    errors.push(`${path.basename(file)} 不是本批分片结果（selection.planId=${String(planId)}），拒绝混入`);
    continue;
  }
  const manifest = manifests.get(planId);
  if (payload.validationMode !== "real" || payload.toolValidationOnly === true || payload.smoke === true) {
    errors.push(`${planId} 不是真实正式运行（validationMode=${payload.validationMode}）`);
    continue;
  }
  if (payload.knowledgeMode !== manifest.mode) {
    errors.push(`${planId} 模式 ${payload.knowledgeMode} != 清单 ${manifest.mode}`);
    continue;
  }
  if (Number(payload.globalRound) !== Number(manifest.globalRound)) {
    errors.push(`${planId} 轮次 ${payload.globalRound} != 清单 ${manifest.globalRound}`);
    continue;
  }
  if (payload.selection?.idsSha256 !== manifest.idsSha256) {
    errors.push(`${planId} 清单指纹不一致（结果 ${payload.selection?.idsSha256}）`);
    continue;
  }
  if (bySubBatch.has(planId)) {
    errors.push(`${planId} 出现多份结果文件（重复汇总）`);
    continue;
  }
  bySubBatch.set(planId, payload);
  provenance.push({
    subBatchId: planId,
    file: path.basename(file),
    fileSha256: sha256(raw),
    runId: payload.runId ?? null,
  });
}

/* 身份一致性：模型 / HEAD / 生成参数 / 索引身份必须跨子批相同。 */
const identityOf = (payload) => {
  const diagStart = payload?.identity?.serverDiagnosticsAtStart ?? {};
  const agent = diagStart.agent ?? {};
  const knowledge = diagStart.knowledge ?? {};
  const indexInfo = diagStart.index ?? {};
  return {
    model: agent.model ?? null,
    provider: agent.provider ?? null,
    maxOutputTokens: agent.maxOutputTokens ?? null,
    timeoutMs: agent.timeoutMs ?? null,
    head: diagStart?.build?.head ?? null,
    indexVersion: knowledge?.expected?.indexVersion ?? indexInfo?.indexVersion ?? null,
    configSha256: knowledge?.expected?.configSha256 ?? indexInfo?.retrievalConfigSha256 ?? null,
    engine: knowledge?.expected?.engine ?? indexInfo?.retrievalEngine ?? null,
    keyFingerprint: agent.keyFingerprint ?? null,
  };
};

const identities = new Map();
for (const [planId, payload] of bySubBatch) {
  const ident = identityOf(payload);
  const key = JSON.stringify(ident);
  if (!identities.has(key)) identities.set(key, { ident, subBatchIds: [] });
  identities.get(key).subBatchIds.push(planId);
}
if (identities.size > 1) {
  const variants = [...identities.values()].map((item) => ({
    identity: item.ident,
    subBatchIds: item.subBatchIds.slice(0, 5),
    count: item.subBatchIds.length,
  }));
  errors.push(`身份漂移：出现 ${identities.size} 组不同的模型/HEAD/索引身份 ${JSON.stringify(variants)}`);
}
const expectedIdentity = identities.size === 1 ? [...identities.values()][0].ident : null;

/* 完整性：每组每轮 = 清单题号 × 轮次。 */
const merged = {};
for (const mode of ["off", "answer"]) {
  const modeManifests = index.subBatches.filter((item) => item.mode === mode);
  const results = [];
  const missing = [];
  const duplicates = [];
  const unexpected = [];
  const badRounds = [];
  const seen = new Set();
  const accounting = {
    agentRequests: 0,
    providerHttpCalls: 0,
    providerPrimaryCalls: 0,
    providerFallbackCalls: 0,
    toolCalls: 0,
    failures: 0,
    cancellations: 0,
    inputTokens: 0,
    outputTokens: 0,
    unknownUsage: 0,
    knownUsageSamples: 0,
  };
  let missingSubBatches = 0;

  for (const manifest of modeManifests) {
    const payload = bySubBatch.get(manifest.subBatchId);
    if (!payload) {
      missingSubBatches += 1;
      for (const id of manifest.questionIds) missing.push(`${id}#r${manifest.globalRound}`);
      continue;
    }
    const acc = payload.accounting ?? {};
    for (const field of Object.keys(accounting)) accounting[field] += Number(acc[field] ?? 0);
    for (const row of payload.results ?? []) {
      const round = Number(row.repeat);
      if (!Number.isInteger(round) || round < 1 || round > MAX_ROUNDS) {
        badRounds.push(`${row.id}#${row.repeat}`);
        continue;
      }
      if (!manifest.questionIds.includes(row.id)) {
        unexpected.push(`${row.id}#r${round}（不在 ${manifest.subBatchId} 清单）`);
        continue;
      }
      const key = `${row.group}:${row.id}:${round}`;
      if (seen.has(key)) duplicates.push(key);
      seen.add(key);
      results.push(row);
    }
  }

  const expected = new Set();
  for (const manifest of modeManifests) {
    for (const id of manifest.questionIds) expected.add(`${id}#r${manifest.globalRound}`);
  }
  for (const key of expected) {
    const [id, round] = key.split("#r");
    const found = results.some((row) => row.id === id && Number(row.repeat) === Number(round));
    if (!found) missing.push(`${id}#r${round}`);
  }

  const groupCounts = {};
  for (const row of results) groupCounts[row.group] = (groupCounts[row.group] ?? 0) + 1;

  const integrity = {
    expectedSamples: expected.size,
    actualSamples: results.length,
    uniqueSamples: seen.size,
    missingSubBatches,
    missing: [...new Set(missing)],
    duplicates: [...new Set(duplicates)],
    unexpected,
    badRounds,
    complete:
      missingSubBatches === 0 &&
      missing.length === 0 &&
      duplicates.length === 0 &&
      unexpected.length === 0 &&
      badRounds.length === 0 &&
      results.length === expected.size,
  };

  const partial = {
    batchId: index.batchId,
    mergedAt: new Date().toISOString(),
    knowledgeMode: mode,
    repeat: MAX_ROUNDS,
    groups: index.groupOrder ?? ["core", "regression", "unseen", "defect", "negative"],
    limit: null,
    smoke: false,
    validationMode: "real",
    toolValidationOnly: false,
    mode: "real",
    identity: {
      expected: expectedIdentity,
      subBatchCount: modeManifests.length,
      mergedFromIndex: path.basename(indexPath),
      provenance: provenance.filter((item) =>
        modeManifests.some((manifest) => manifest.subBatchId === item.subBatchId),
      ),
    },
    accounting,
    integrity,
    groupCounts,
    /* 未完成时显式 INCOMPLETE，禁止伪造 */
    status: integrity.complete ? "COMPLETE" : "INCOMPLETE",
    results,
  };
  merged[mode] = partial;
  const outFile = path.join(outDir, mode === "off" ? "a-off.json" : "b-answer.json");
  writeFileSync(outFile, `${JSON.stringify(partial, null, 2)}\n`);
  console.log(
    `[merge] ${mode} ${integrity.complete ? "COMPLETE" : "INCOMPLETE"} samples=${results.length}/${expected.size} missingBatches=${missingSubBatches} -> ${outFile}`,
  );
}

const totalExpected = (index.expectedSamples ?? 0);
const totalActual = merged.off.results.length + merged.answer.results.length;
const allComplete = merged.off.integrity.complete && merged.answer.integrity.complete && errors.length === 0;
console.log(
  `[merge] overall ${allComplete ? "COMPLETE" : "INCOMPLETE"} samples=${totalActual}/${totalExpected} errors=${errors.length}`,
);
for (const error of errors.slice(0, 10)) console.error(`  ERROR ${error}`);
if (!allComplete) process.exitCode = 1;
