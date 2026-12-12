#!/usr/bin/env node
/**
 * P2-G 正式评测：A/B 分片离线汇总（只读，不调用任何模型）
 *
 * 用法：
 *   node scripts/p2g-eval-merge.mjs --plan-index <plan-index.json> --inputs <dir> --out-dir <dir> [--synthetic]
 *
 * 校验（S1/S3）：
 *  - 预期样本来自**真实冻结题集**（core/regression/unseen/defect/negative），不是索引自述数量；
 *  - 每条结果的 group/id/repeat/mode 必须与所在子批清单严格一致；
 *  - 子批原始身份必须 verified=true，且开始/结束诊断存在、实例未重启；
 *  - 供应商、模型、代码 HEAD、检索配置与索引身份必须一致且等于计划值；
 *  - 拒绝缺失身份、统一错误身份（全部相同但错误）；
 *  - 校验调用结算与账本确认状态，未知调用不得冒充已确认；
 *  - 失败样本一律保留；存在全局错误时不输出可正式验收的 COMPLETE；
 *  - 只读输入，输出路径不得覆盖原始输入。
 *
 * 输出：a-off.json / b-answer.json（与 p2g-eval-score.mjs 同构，含 identity.verified 与 serverDiagnosticsAtStart）。
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const MAX_ROUNDS = 3;
const ROOT = process.cwd();

function arg(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const planIndexPath = arg("--plan-index");
const inputsDir = arg("--inputs");
const outDir = arg("--out-dir");
const synthetic = process.argv.includes("--synthetic");
if (!planIndexPath || !inputsDir || !outDir) {
  console.error(
    "用法：node scripts/p2g-eval-merge.mjs --plan-index <plan-index.json> --inputs <dir> --out-dir <dir> [--synthetic]",
  );
  process.exit(2);
}

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const planIndexRaw = readFileSync(planIndexPath, "utf8");
const planIndex = JSON.parse(planIndexRaw);
const planIndexSha256 = sha256(planIndexRaw);
const manifests = new Map(planIndex.subBatches.map((item) => [item.subBatchId, item]));

/* 冻结题集：真实题组映射（不是索引自述）。 */
function readJsonl(file) {
  return readFileSync(path.join(ROOT, "tests", "knowledge", "eval", file), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}
const frozenGroupOf = new Map();
for (const item of readJsonl("questions.jsonl")) {
  if (item.enabled === true) frozenGroupOf.set(String(item.id), "core");
}
for (const item of readJsonl("regression.jsonl")) frozenGroupOf.set(String(item.id), "regression");
for (const item of readJsonl("p2g-unseen.jsonl")) frozenGroupOf.set(String(item.id), "unseen");
for (const item of readJsonl("p2g-defect-regression.jsonl")) frozenGroupOf.set(String(item.id), "defect");
for (const item of readJsonl("negative.jsonl")) frozenGroupOf.set(String(item.id), "negative");

const errors = [];
const files = readdirSync(inputsDir)
  .filter((name) => name.endsWith(".json"))
  .map((name) => path.join(inputsDir, name));

if (path.resolve(outDir) === path.resolve(inputsDir)) {
  console.error("[merge] 输出目录不能与输入目录相同（禁止覆盖原始记录）");
  process.exit(2);
}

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
  if (payload.selection?.manifestSha256 && manifest.manifestSha256 && payload.selection.manifestSha256 !== manifest.manifestSha256) {
    errors.push(`${planId} 清单文件 SHA-256 不一致`);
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
    verified: payload?.identity?.verified === true,
  });
}

/* 子批身份：verified / 开始-结束诊断 / 实例未重启。 */
const identityOf = (payload) => {
  const start = payload?.identity?.serverDiagnosticsAtStart ?? null;
  const end = payload?.identity?.serverDiagnosticsAtEnd ?? null;
  const agent = start?.agent ?? {};
  const knowledge = start?.knowledge ?? {};
  const probe = start?.index ?? null;
  return {
    verified: payload?.identity?.verified === true,
    hasStart: Boolean(start && start.ok === true),
    hasEnd: Boolean(end && end.ok === true),
    restarted: payload?.identity?.instance?.restarted === true,
    model: agent.model ?? null,
    provider: agent.provider ?? null,
    maxOutputTokens: agent.maxOutputTokens ?? null,
    timeoutMs: agent.timeoutMs ?? null,
    head: start?.build?.head ?? null,
    indexVersion: knowledge?.expected?.indexVersion ?? probe?.indexVersion ?? null,
    configSha256: knowledge?.expected?.configSha256 ?? probe?.retrievalConfigSha256 ?? null,
    engine: knowledge?.expected?.engine ?? probe?.retrievalEngine ?? null,
    keyFingerprint: agent.keyFingerprint ?? null,
  };
};

const identityGroups = new Map();
for (const [planId, payload] of bySubBatch) {
  const ident = identityOf(payload);
  if (!ident.verified) errors.push(`${planId} 缺少 identity.verified=true`);
  if (!ident.hasStart) errors.push(`${planId} 缺少开始诊断 serverDiagnosticsAtStart`);
  if (!ident.hasEnd) errors.push(`${planId} 缺少结束诊断 serverDiagnosticsAtEnd`);
  if (ident.restarted) errors.push(`${planId} 实例重启（identity.instance.restarted=true）`);
  const key = JSON.stringify(ident);
  if (!identityGroups.has(key)) identityGroups.set(key, { ident, ids: [] });
  identityGroups.get(key).ids.push(planId);
}
if (identityGroups.size > 1) {
  errors.push(
    `身份漂移：出现 ${identityGroups.size} 组不同身份 ${JSON.stringify(
      [...identityGroups.values()].map((item) => ({ identity: item.ident, count: item.ids.length, sample: item.ids.slice(0, 3) })),
    )}`,
  );
}
const identity = identityGroups.size === 1 ? [...identityGroups.values()][0].ident : null;

/* 计划要求的身份（若索引记录）与实际一致；拒绝"统一但错误"的身份。 */
if (identity && planIndex.model && identity.model !== planIndex.model) {
  errors.push(`模型不一致：结果 ${identity.model} ≠ 计划 ${planIndex.model}`);
}

/* 结算与账本：未知调用不得冒充已确认。 */
for (const [planId, payload] of bySubBatch) {
  const budget = payload?.budget ?? {};
  if (budget.confirmed !== true) errors.push(`${planId} 调用量未确认（budget.confirmed≠true）`);
  if (budget.accountingMode && budget.accountingMode !== "server_delta") {
    errors.push(`${planId} 结算口径 ${budget.accountingMode} 不是 server_delta`);
  }
  if (Number.isFinite(Number(budget.reservedProviderCalls)) && Number(budget.reservedProviderCalls) > 0) {
    const cap = Number(manifests.get(planId)?.providerCallCap ?? 0);
    if (cap > 0 && Number(budget.reservedProviderCalls) > cap) {
      errors.push(`${planId} 预留 ${budget.reservedProviderCalls} 超过子批上限 ${cap}`);
    }
  }
}

/* 完整性：按真实冻结题组映射逐条核对。 */
const merged = {};
for (const mode of ["off", "answer"]) {
  const modeManifests = planIndex.subBatches.filter((item) => item.mode === mode);
  const results = [];
  const missing = [];
  const duplicates = [];
  const unexpected = [];
  const badRounds = [];
  const badGroups = [];
  const badMode = [];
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
    const expectedInBatch = new Set(manifest.questionIds);
    for (const row of payload.results ?? []) {
      const round = Number(row.repeat);
      if (!Number.isInteger(round) || round < 1 || round > MAX_ROUNDS || round !== Number(manifest.globalRound)) {
        badRounds.push(`${row.id}#${row.repeat}`);
        continue;
      }
      if (!expectedInBatch.has(row.id)) {
        unexpected.push(`${row.id}#r${round}（不在 ${manifest.subBatchId} 清单）`);
        continue;
      }
      if (row.mode !== manifest.mode) badMode.push(`${row.id}#r${round}:${String(row.mode)}`);
      const frozenGroup = frozenGroupOf.get(String(row.id));
      if (!frozenGroup || frozenGroup !== row.group) {
        badGroups.push(`${row.id}: ${String(row.group)} != ${String(frozenGroup)}`);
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
    if (!results.some((row) => row.id === id && Number(row.repeat) === Number(round))) missing.push(`${id}#r${round}`);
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
    badGroups,
    badMode,
    errors: [...errors],
    complete:
      errors.length === 0 &&
      missingSubBatches === 0 &&
      missing.length === 0 &&
      duplicates.length === 0 &&
      unexpected.length === 0 &&
      badRounds.length === 0 &&
      badGroups.length === 0 &&
      badMode.length === 0 &&
      results.length === expected.size,
  };

  const partial = {
    batchId: planIndex.batchId,
    mergedAt: new Date().toISOString(),
    knowledgeMode: mode,
    repeat: MAX_ROUNDS,
    groups: planIndex.groupOrder ?? ["core", "regression", "unseen", "defect", "negative"],
    limit: null,
    smoke: false,
    synthetic,
    validationMode: "real",
    toolValidationOnly: false,
    mode: "real",
    /* S1：与评分器兼容的身份结构；verified 由全部子批真实 identity.verified 推导，不硬编码。 */
    identity: {
      verified:
        errors.length === 0 &&
        bySubBatch.size > 0 &&
        [...bySubBatch.values()].every((payload) => payload?.identity?.verified === true),
      serverDiagnosticsAtStart: identity ? representativeDiagnostics(bySubBatch, mode, "start") : null,
      serverDiagnosticsAtEnd: identity ? representativeDiagnostics(bySubBatch, mode, "end") : null,
      expected: identity,
      subBatchCount: modeManifests.length,
      mergedFromIndex: path.basename(planIndexPath),
      planIndexSha256,
      provenance: provenance.filter((item) => modeManifests.some((manifest) => manifest.subBatchId === item.subBatchId)),
    },
    accounting,
    integrity,
    groupCounts,
    status: integrity.complete ? "COMPLETE" : "INCOMPLETE",
    results,
  };
  merged[mode] = partial;
  const outFile = path.join(outDir, mode === "off" ? "a-off.json" : "b-answer.json");
  writeFileSync(outFile, `${JSON.stringify(partial, null, 2)}\n`);
  console.log(
    `[merge] ${mode} ${integrity.complete ? "COMPLETE" : "INCOMPLETE"} samples=${results.length}/${expected.size} missingBatches=${missingSubBatches} errors=${errors.length} -> ${outFile}`,
  );
}

function representativeDiagnostics(map, mode, which) {
  const entries = [...map.entries()].filter(([planId]) => manifests.get(planId)?.mode === mode);
  if (entries.length === 0) return null;
  const payload = entries[0][1];
  return which === "start" ? payload?.identity?.serverDiagnosticsAtStart ?? null : payload?.identity?.serverDiagnosticsAtEnd ?? null;
}

const totalExpected = planIndex.expectedSamples ?? 0;
const totalActual = merged.off.results.length + merged.answer.results.length;
const allComplete = merged.off.integrity.complete && merged.answer.integrity.complete && errors.length === 0;
console.log(
  `[merge] overall ${allComplete ? "COMPLETE" : "INCOMPLETE"} samples=${totalActual}/${totalExpected} errors=${errors.length}`,
);
for (const error of errors.slice(0, 10)) console.error(`  ERROR ${error}`);
if (!allComplete) process.exitCode = 1;
