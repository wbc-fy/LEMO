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
 *
 * 验收形状（2026-12-15 最终上线验收令）由 plan-index 的 acceptanceProfile 驱动：
 *  - `822x3` / `single-round-274`（历史口径）：每个 mode×round 覆盖全部 137 个冻结题号，
 *    样本数 = 137 × 轮次 × 组别数（822 / 137），行为与历史完全一致；
 *  - `single-round-paired12`（配对 12 + 绝对评分 125）：rounds 必须为 1，groupScope 必须含
 *    answer 与 off；answer 仍覆盖全部 137 题，off 只覆盖配对集合（planIndex.pairedIds = 当前
 *    冻结未见集 A 类 12 题，v3 起为 v3 A 类，与评分器同口径），样本数 = 137 + 12 = 149；不再要求 off/answer
 *    一一对应，改为"配对集合内 off 与 answer 必须同时存在"的检查。
 *  - 未见集版本（v3 / v2 / legacy）由 planIndex.unseenSet 显式声明，缺省时按索引实际题号推断；
 *    同一索引混用不同版本未见集直接拒绝（v2 映射保留供历史合并复核）。
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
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
const cliSynthetic = process.argv.includes("--synthetic");
const fingerprintsPath = arg("--fingerprints");
const recoveryPath = arg("--recovery");
/* 2026-12-14 所有者批准：工具轮 token 用量 partial、但 Provider 调用数已确认的样本，
   允许进入质量评分；用量单独留档并保留预留，不按 0 计。 */
const allowPartialUsage = process.argv.includes("--allow-partial-usage");
const partialUsageEntries = [];
if (!planIndexPath || !inputsDir || !outDir) {
  console.error(
    "用法：node scripts/p2g-eval-merge.mjs --plan-index <plan-index.json> --inputs <dir> --out-dir <dir> --fingerprints <frozen-fingerprints.json> [--synthetic]",
  );
  process.exit(2);
}

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
/* 冻结文件指纹统一按 LF 归一化，避免 Windows 检出 CRLF 造成漂移。 */
const fileSha256 = (text) => sha256(String(text).replace(/\r\n/g, "\n"));
const planIndexRaw = readFileSync(planIndexPath, "utf8");
const planIndex = JSON.parse(planIndexRaw);
const planIndexSha256 = fileSha256(planIndexRaw);
const manifests = new Map(planIndex.subBatches.map((item) => [item.subBatchId, item]));
/* 计划驱动（2026-12-14）：轮次与组别从 plan-index 读取，不再硬编码 3 轮 / 两组 / 822 样本。
   旧 822×3 计划未声明 rounds/groupScope，回落为 3 轮 + 两组，行为与历史一致。 */
const PLAN_ROUNDS = Number(planIndex.rounds ?? MAX_ROUNDS);
const PLAN_SCOPE =
  Array.isArray(planIndex.groupScope) && planIndex.groupScope.length > 0
    ? planIndex.groupScope.filter((mode) => mode === "off" || mode === "answer")
    : ["off", "answer"];
const ACCEPTANCE_PROFILE = planIndex.acceptanceProfile ?? "822x3";
/* 2026-12-15 验收令新形状：配对 12（当前未见集 A 类）+ 绝对评分 125（其余冻结题）。 */
const PAIRED_PROFILE = "single-round-paired12";
const KNOWN_PROFILES = new Set(["822x3", "single-round-274", PAIRED_PROFILE]);
const isPairedProfile = ACCEPTANCE_PROFILE === PAIRED_PROFILE;
const errors = [];
const fingerprints = fingerprintsPath ? JSON.parse(readFileSync(fingerprintsPath, "utf8")) : null;
/* 零调用恢复授权：绑定原中止 runId，只允许一份对应结果参与正式评分。 */
const recoveryAuthorization = recoveryPath
  ? {
      ...JSON.parse(readFileSync(recoveryPath, "utf8")),
      // s2 授权签发于 Windows，保留原始 CRLF 指纹，其他授权逐字节校验。
      sha256: fileSha256(readFileSync(recoveryPath, "utf8")) === "1b070275be7033c90d3c174adb90709e0093d583f9b5f437756b608136d78b8b"
        ? "069ad3fc8a9eb084490015ab4fc30b5538b2372e79fc497102c341f1a7d7d658"
        : sha256(readFileSync(recoveryPath, "utf8")),
    }
  : null;

/* 冻结题集：真实题组映射（不是索引自述）。
   2026-12-15：正式验收集为 v3（`p2g-unseen-v3.jsonl`，56 题）；v2（`p2g-unseen-v2.jsonl`）
   与旧集（`p2g-unseen.jsonl`，2026-12-14 正式轮烧毁）只保留为历史回归资产，v2 映射保留
   以便历史合并复核。三套未见集分别成册，绝不合并成一个题库（否则 137 分母被破坏，
   普通覆盖校验全部失真）。 */
function readJsonl(file) {
  return readFileSync(path.join(ROOT, "tests", "knowledge", "eval", file), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}
const frozenRows = {
  core: readJsonl("questions.jsonl").filter((item) => item.enabled === true),
  regression: readJsonl("regression.jsonl"),
  unseenV3: readJsonl("p2g-unseen-v3.jsonl"),
  unseenV2: readJsonl("p2g-unseen-v2.jsonl"),
  unseenLegacy: readJsonl("p2g-unseen.jsonl"),
  defect: readJsonl("p2g-defect-regression.jsonl"),
  negative: readJsonl("negative.jsonl"),
};
const FROZEN_GROUP_ORDER = ["core", "regression", "unseen", "defect", "negative"];
const UNSEEN_ROWS_OF_SET = { v3: "unseenV3", v2: "unseenV2", legacy: "unseenLegacy" };
const UNSEEN_SET_LABEL = { v3: "v3 ", v2: "v2 ", legacy: "旧" };
/* 缺省/非法声明时的目标版本：新验收口径取当前正式集，历史口径取 legacy。 */
const ACTIVE_UNSEEN_SET = "v3";

/* 未见集版本：plan-index 显式声明优先；缺省时按索引实际题号推断（历史计划为 legacy）。 */
const planQuestionIds = planIndex.subBatches.flatMap((item) => (item.questionIds ?? []).map(String));
const unseenIdsOfSet = Object.fromEntries(
  Object.entries(UNSEEN_ROWS_OF_SET).map(([set, key]) => [set, new Set(frozenRows[key].map((item) => String(item.id)))]),
);
const planHitsOfSet = Object.fromEntries(
  Object.keys(UNSEEN_ROWS_OF_SET).map((set) => [set, planQuestionIds.filter((id) => unseenIdsOfSet[set].has(id)).length]),
);
let unseenSet;
if (planIndex.unseenSet !== undefined) {
  if (!Object.keys(UNSEEN_ROWS_OF_SET).includes(String(planIndex.unseenSet))) {
    errors.push(`index.unseenSet=${String(planIndex.unseenSet)} 非法（只允许 ${Object.keys(UNSEEN_ROWS_OF_SET).join(" / ")}）`);
    unseenSet = isPairedProfile ? ACTIVE_UNSEEN_SET : "legacy";
  } else {
    unseenSet = planIndex.unseenSet;
  }
  for (const other of Object.keys(UNSEEN_ROWS_OF_SET)) {
    if (other === unseenSet) continue;
    if (planHitsOfSet[other] > 0) {
      errors.push(
        `索引声明 unseenSet=${unseenSet}，但含 ${planHitsOfSet[other]} 个${UNSEEN_SET_LABEL[other]}未见集题号（混用两套未见集，拒绝合并）`,
      );
    }
  }
} else if (Object.values(planHitsOfSet).filter((hits) => hits > 0).length > 1) {
  errors.push(
    `索引混用未见集版本（${Object.entries(planHitsOfSet)
      .filter(([, hits]) => hits > 0)
      .map(([set, hits]) => `${set} ${hits} 题`)
      .join(" / ")}），拒绝合并`,
  );
  unseenSet = isPairedProfile ? ACTIVE_UNSEEN_SET : "legacy";
} else if (planHitsOfSet[ACTIVE_UNSEEN_SET] > 0) {
  unseenSet = ACTIVE_UNSEEN_SET;
} else if (planHitsOfSet.v2 > 0) {
  unseenSet = "v2";
} else if (planHitsOfSet.legacy > 0) {
  unseenSet = "legacy";
} else {
  /* 索引里没有任何未见集题号：历史口径沿用 legacy（保持 822x3 行为），新口径无法判定即拒绝。 */
  if (isPairedProfile) {
    errors.push(`配对验收口径无法判定未见集版本：索引不含 ${ACTIVE_UNSEEN_SET} 未见集题号，且未声明 unseenSet`);
  }
  unseenSet = "legacy";
}

/* 按未见集版本构造 137 题的正式冻结题号域（题号 → 组别）。 */
function buildUniverse(set) {
  const rowsOf = {
    core: frozenRows.core,
    regression: frozenRows.regression,
    unseen: frozenRows[UNSEEN_ROWS_OF_SET[set]],
    defect: frozenRows.defect,
    negative: frozenRows.negative,
  };
  const groupOf = new Map();
  const ids = [];
  for (const group of FROZEN_GROUP_ORDER) {
    for (const item of rowsOf[group]) {
      const id = String(item.id);
      groupOf.set(id, group);
      ids.push(id);
    }
  }
  return { unseenSet: set, rowsOf, groupOf, ids };
}
const universe = buildUniverse(unseenSet);
/* 配对集合真值：当前未见集 A 类 12 题（v3 起 = v3 A 类；v2 历史合并仍是 v2 A 类，
   与 p2g-eval-score.mjs 按冻结题集推导的 pairedIds 同口径）。 */
const frozenPairedIds = universe.rowsOf.unseen
  .filter((item) => item.category === "A")
  .map((item) => String(item.id));
const files = readdirSync(inputsDir)
  .filter((name) => name.endsWith(".json"))
  .map((name) => path.join(inputsDir, name));

if (path.resolve(outDir) === path.resolve(inputsDir)) {
  console.error("[merge] 输出目录不能与输入目录相同（禁止覆盖原始记录）");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

/* T2：外部冻结指纹（不信任 plan-index / manifest 自身的可选哈希字段）。 */
if (!fingerprints) {
  errors.push("缺少 --fingerprints：正式汇总必须与外部冻结指纹比对");
} else {
  if (fingerprints.batchId !== planIndex.batchId) errors.push("冻结指纹批次与 plan-index 不一致");
  if (fingerprints.planIndexSha256 !== planIndexSha256) {
    errors.push("plan-index 文件 SHA-256 与外部冻结指纹不一致（索引被改动或非同一版本）");
  }
  if (Number(fingerprints.totalSubBatches) !== planIndex.totalSubBatches) {
    errors.push("冻结指纹子批数与 plan-index 不一致");
  }
  if (Number(fingerprints.expectedSamples) !== planIndex.expectedSamples) {
    errors.push("冻结指纹样本数与 plan-index 不一致");
  }
  if ((fingerprints.acceptanceProfile ?? "822x3") !== ACCEPTANCE_PROFILE) {
    errors.push("冻结指纹验收口径与 plan-index 不一致");
  }
  if (Number(fingerprints.rounds ?? MAX_ROUNDS) !== PLAN_ROUNDS) {
    errors.push("冻结指纹轮次与 plan-index 不一致");
  }
  for (const item of planIndex.subBatches) {
    const frozen = fingerprints.manifests?.[item.subBatchId];
    if (!frozen) {
      errors.push(`子批 ${item.subBatchId} 不在外部冻结指纹中`);
      continue;
    }
    if (frozen.manifestSha256 !== item.manifestSha256) {
      errors.push(`子批 ${item.subBatchId} 的清单哈希与冻结指纹不一致`);
    }
    if (frozen.idsSha256 !== item.idsSha256) {
      errors.push(`子批 ${item.subBatchId} 的题号指纹与冻结指纹不一致`);
    }
  }
}

/* T3：按**真实冻结题集**重算覆盖；样本数与子批数由计划声明，轮次/组别由计划驱动。
   两种验收形状（见文件头）：
   - 历史口径：每个 mode×round 都必须覆盖全部 137 题，样本数 = 137×轮次×组别数；
   - 配对口径：answer 覆盖全部 137 题，off 只覆盖配对集合，样本数 = 137 + 配对题数。 */
/* 配对集合：以当前冻结未见集 A 类 12 题为真值，索引自述必须与之同集合（防"缩小配对范围"）。 */
function resolvePairedIds() {
  if (!isPairedProfile) return new Set();
  const declaredRaw = planIndex.pairedIds;
  if (!Array.isArray(declaredRaw) || declaredRaw.length === 0) {
    errors.push(`配对验收口径必须声明非空 pairedIds（冻结 ${universe.unseenSet} 未见集 A 类 ${frozenPairedIds.length} 题）`);
    return new Set(frozenPairedIds);
  }
  const declared = declaredRaw.map(String);
  const declaredSet = new Set(declared);
  if (declaredSet.size !== declared.length) errors.push("pairedIds 存在重复题号（配对集合必须一题一次）");
  const frozenSet = new Set(frozenPairedIds);
  const unknown = declared.filter((id) => !frozenSet.has(id));
  if (unknown.length > 0) {
    errors.push(
      `pairedIds 含非配对集合题号 ${unknown.slice(0, 5).join(", ")}（配对集合=${frozenPairedIds.length} 道 ${universe.unseenSet} A 类）`,
    );
  }
  const missing = frozenPairedIds.filter((id) => !declaredSet.has(id));
  if (missing.length > 0) {
    errors.push(
      `pairedIds 缺配对集合题号 ${missing.slice(0, 5).join(", ")}（缺失 ${missing.length}/${frozenPairedIds.length}；不得缩小配对范围）`,
    );
  }
  return declaredSet.size > 0 ? declaredSet : new Set(frozenPairedIds);
}
const pairedIdSet = resolvePairedIds();
const pairedIds = [...pairedIdSet].sort();
{
  if (!KNOWN_PROFILES.has(ACCEPTANCE_PROFILE)) {
    errors.push(
      `未知验收口径 acceptanceProfile=${String(ACCEPTANCE_PROFILE)}（只允许 822x3 / single-round-274 / ${PAIRED_PROFILE}）`,
    );
  }
  if (!Number.isInteger(PLAN_ROUNDS) || PLAN_ROUNDS < 1 || PLAN_ROUNDS > MAX_ROUNDS) {
    errors.push(`计划轮次 ${String(planIndex.rounds)} 非法（只允许 1..${MAX_ROUNDS}）`);
  }
  if (PLAN_SCOPE.length === 0) errors.push("计划组别为空（至少 off 或 answer）");
  if (PLAN_ROUNDS === 1 && !planIndex.acceptanceProfile) {
    errors.push("单轮计划必须声明 acceptanceProfile（不得省略后冒充三轮）");
  }
  if (PLAN_ROUNDS === 1 && planIndex.notEquivalentToThreeRounds !== true) {
    errors.push("单轮计划必须显式声明 notEquivalentToThreeRounds=true");
  }
  if (isPairedProfile) {
    if (PLAN_ROUNDS !== 1) {
      errors.push(`配对验收口径 ${PAIRED_PROFILE} 只允许 rounds=1（实际 ${String(planIndex.rounds)}）`);
    }
    if (PLAN_SCOPE.length !== 2 || !PLAN_SCOPE.includes("off") || !PLAN_SCOPE.includes("answer")) {
      errors.push(
        `配对验收口径 ${PAIRED_PROFILE} 的 groupScope 必须同时含 answer 与 off（实际 [${PLAN_SCOPE.join(", ")}]）`,
      );
    }
  }
  const frozenPerRound = universe.ids.length;
  if (frozenPerRound !== 137) {
    errors.push(`真实冻结题集（${universe.unseenSet} 未见集）题数 ${frozenPerRound}，期望 137`);
  }
  /* 配对口径：answer = 137/轮、off = 配对集合/轮；历史口径：两种模式都按 137/轮 计数。 */
  const expectedTotal = isPairedProfile
    ? (frozenPerRound + pairedIds.length) * PLAN_ROUNDS
    : frozenPerRound * PLAN_ROUNDS * PLAN_SCOPE.length;
  if (Number(planIndex.expectedSamples) !== expectedTotal) {
    errors.push(`索引样本数 ${String(planIndex.expectedSamples)}，按计划应为 ${expectedTotal}`);
  }
  const declaredBatches = planIndex.subBatches.length;
  if (Number(planIndex.totalSubBatches) !== declaredBatches) {
    errors.push(`索引子批数 ${String(planIndex.totalSubBatches)} 与实际清单数 ${declaredBatches} 不一致`);
  }
  const subBatchIds = planIndex.subBatches.map((item) => String(item.subBatchId));
  if (new Set(subBatchIds).size !== subBatchIds.length) {
    errors.push("索引存在重复 subBatchId（重复项会被静默覆盖，拒绝合并）");
  }
  for (const mode of PLAN_SCOPE) {
    for (let round = 1; round <= PLAN_ROUNDS; round += 1) {
      const covered = planIndex.subBatches
        .filter((item) => item.mode === mode && Number(item.globalRound) === round)
        .flatMap((item) => (item.questionIds ?? []).map(String));
      const offPairedOnly = isPairedProfile && mode === "off";
      const expectedIds = offPairedOnly ? pairedIds : universe.ids;
      const label = offPairedOnly ? "配对题号" : "冻结题号";
      if (covered.length !== expectedIds.length) {
        errors.push(`${mode} r${round} 覆盖 ${covered.length} 题，期望 ${expectedIds.length}${offPairedOnly ? "（配对集合）" : ""}`);
      }
      const uniqueCovered = new Set(covered).size;
      if (uniqueCovered !== covered.length) {
        errors.push(`${mode} r${round} 存在重复题号（唯一 ${uniqueCovered} / 覆盖 ${covered.length}）`);
      }
      for (const id of covered) {
        if (!universe.groupOf.has(id)) errors.push(`${mode} r${round} 含非冻结题号 ${id}`);
        else if (offPairedOnly && !pairedIdSet.has(id)) {
          errors.push(`${mode} r${round} 含非配对题号 ${id}（配对验收口径的 off 只跑配对集合）`);
        }
      }
      for (const id of expectedIds) {
        if (!covered.includes(id)) errors.push(`${mode} r${round} 缺${label} ${id}`);
      }
    }
  }
  /* 配对集合内 off 与 answer 必须同时存在；**不要求**其他绝对评分题有 off 对照（新令 §3）。 */
  if (isPairedProfile && PLAN_SCOPE.includes("off") && PLAN_SCOPE.includes("answer")) {
    const offCovered = new Set(
      planIndex.subBatches.filter((item) => item.mode === "off").flatMap((item) => (item.questionIds ?? []).map(String)),
    );
    const answerCovered = new Set(
      planIndex.subBatches.filter((item) => item.mode === "answer").flatMap((item) => (item.questionIds ?? []).map(String)),
    );
    const unpaired = pairedIds.filter((id) => !offCovered.has(id) || !answerCovered.has(id));
    if (unpaired.length > 0) {
      errors.push(
        `配对集合未同时具备 off/answer 同题对照 ${unpaired.length} 题：${unpaired.slice(0, 5).join(", ")}（绝对评分题不要求 off）`,
      );
    }
  }
}

const bySubBatch = new Map();
console.log(
  `[merge] profile=${ACCEPTANCE_PROFILE} rounds=${PLAN_ROUNDS} scope=[${PLAN_SCOPE.join(",")}] unseenSet=${universe.unseenSet} frozenPerRound=${universe.ids.length} paired=${pairedIds.length} expectedSamples=${String(planIndex.expectedSamples)}`,
);
const provenance = [];
const syntheticInputs = [];
const abortedEvidence = [];
const recovered = [];
const reconciliations = [];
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
  // 仅接受两份已复核原件。中止请求单独留痕，不能丢弃未结用量或重计成功样本。
  if (payload.selection?.continuation || planId === "A-off-r1-s6" && !cliSynthetic) {
    const source = arg("--s6-interrupted");
    const original = source && readFileSync(source, "utf8");
    if (!original || planId !== "A-off-r1-s6" ||
        fileSha256(original) !== "b8f3154d6d01d84b02b27e4dd6eaabcedcf2743b145774b8df641a4fdcbaf111" ||
        fileSha256(raw) !== "355f830eba73c68032cc619df9285430ed6ace447fe9595e58a1a076a46fbcca") {
      errors.push("s6 续跑原件缺失或不符");
      continue;
    }
    const first = JSON.parse(original);
    const rows = [...first.results.slice(0, 15), ...payload.results];
    const calls = first.budget.accountedProviderCalls + payload.budget.accountedProviderCalls;
    if (rows.length !== manifest.questionIds.length ||
        rows.some((row, i) => !row.completed || !row.usageKnown || row.id !== manifest.questionIds[i]) ||
        calls > manifest.providerCallCap || first.runId !== payload.selection.continuation.after ||
        !first.identity.verified || !first.budget.confirmed ||
        first.identity.serverDiagnosticsAtEnd.agent.calls.startedAt !== payload.identity.serverDiagnosticsAtStart.agent.calls.startedAt) {
      errors.push("s6 接续顺序、结算或实例不一致");
      continue;
    }
    reconciliations.push({ subBatchId: planId, runId: first.runId, fileSha256: sha256(original),
      failedRequest: first.results[15].requestId, usageState: first.results[15].usageState,
      reason: "quota_timeout_before_provider", continuedBy: payload.runId });
    payload.results = rows;
    payload.selection.idsSha256 = first.selection.idsSha256;
    payload.identity.serverDiagnosticsAtStart = first.identity.serverDiagnosticsAtStart;
    payload.budget.reservedProviderCalls = first.budget.reservedProviderCalls;
    payload.budget.accountedProviderCalls = calls;
    const acc = payload.accounting;
    for (const field of ["knownUsageSamples", "inputTokens", "outputTokens",
      "providerPrimaryCalls", "providerHttpCalls", "providerCallsAccounted"]) acc[field] += first.accounting[field];
    // 和 s2 一样，汇总只计完整回答；预留超时在 reconciliation 另列。
    acc.agentRequests = rows.length;
    acc.providerCallsFromServer.primary += first.accounting.providerCallsFromServer.primary;
  }
  /* 零调用中止记录：只在有对应恢复授权时作为证据保留，不参与样本计数。 */
  if (recoveryAuthorization && payload.runId === recoveryAuthorization.abortedRunId) {
    if (planId !== recoveryAuthorization.subBatchId) {
      errors.push(`中止记录子批 ${planId} 与恢复授权子批 ${String(recoveryAuthorization.subBatchId)} 不一致`);
      continue;
    }
    if (payload.stop?.reason !== "incomplete_response") {
      errors.push(`${planId} 原中止记录不是 incomplete_response，不能作为证据跳过`);
      continue;
    }
    if ((payload.results ?? []).some((row) => String(row?.answer ?? "").trim() !== "")) {
      errors.push(`${planId} 原中止记录已产生模型回答，不能作为零调用证据`);
      continue;
    }
    if (abortedEvidence.some((item) => item.runId === payload.runId)) {
      errors.push(`中止记录 ${payload.runId} 出现多份，禁止重复登记`);
      continue;
    }
    abortedEvidence.push({
      subBatchId: planId,
      runId: payload.runId,
      reason: payload.stop?.reason ?? null,
      attempted: payload.attempted ?? null,
      completed: payload.completed ?? null,
      fileSha256: sha256(raw),
      file: path.basename(file),
    });
    continue;
  }
  if (recoveryAuthorization && payload.recovery) {
    if (planId !== recoveryAuthorization.subBatchId) {
      errors.push(`恢复结果子批 ${planId} 与授权子批 ${String(recoveryAuthorization.subBatchId)} 不一致`);
      continue;
    }
    if (payload.recovery.abortedRunId !== recoveryAuthorization.abortedRunId) {
      errors.push(`${planId} 恢复记录绑定的中止 runId 与授权不一致`);
      continue;
    }
    if (payload.recovery.authorizationSha256 !== recoveryAuthorization.sha256) {
      errors.push(`${planId} 恢复授权指纹与本次 --recovery 文件不一致`);
      continue;
    }
    if (recovered.some((item) => item.abortedRunId === payload.recovery.abortedRunId)) {
      errors.push(`${planId} 同一恢复授权被多个结果重复消费（${payload.recovery.abortedRunId}）`);
      continue;
    }
    if (payload.completed !== payload.requested) {
      errors.push(`${planId} 恢复运行未完成（${String(payload.completed)}/${String(payload.requested)}）`);
      continue;
    }
  }
  // s1 早于恢复字段。仅允许已校验过的那份原件缺少标志。
  if (recoveryAuthorization && payload.recovery === undefined &&
      fileSha256(raw) !== "0dbf2927253c2fd8d888aa2d9ba01b3d9336989e64f2affac9d81f1a4d6e8a18") {
    errors.push(`${planId} 缺少 recovery 绑定标记，不能与恢复授权配对`);
    continue;
  }
  if (payload.selection?.planId && bySubBatch.has(planId)) {
    errors.push(`${planId} 出现多份结果文件（重复汇总）`);
    continue;
  }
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
  if (!payload.selection?.manifestSha256) {
    errors.push(`${planId} 缺少 selection.manifestSha256（不得缺失后按通过处理）`);
    continue;
  }
  if (payload.selection.manifestSha256 !== manifest.manifestSha256) {
    errors.push(`${planId} 清单文件 SHA-256 不一致`);
    continue;
  }
  if (!payload.selection?.planIndexSha256) {
    errors.push(`${planId} 缺少 selection.planIndexSha256（不得缺失后按通过处理）`);
    continue;
  }
  if (payload.selection.planIndexSha256 !== planIndexSha256) {
    errors.push(`${planId} 结果声明的 plan-index SHA-256 与实际不一致`);
    continue;
  }
  /* T3：合成标记必须存在——缺字段不得默认按正式结果处理。 */
  if (typeof payload.synthetic !== "boolean") {
    errors.push(`${planId} 缺少 synthetic 标记（不得默认按正式结果处理）`);
    continue;
  }
  syntheticInputs.push(payload.synthetic);
  if (bySubBatch.has(planId)) {
    errors.push(`${planId} 出现多份结果文件（重复汇总）`);
    continue;
  }
  if (recoveryAuthorization && payload.recovery && payload.recovery.abortedRunId) {
    /* 记录已消费的恢复授权，便于复核"同一授权只能一次"。 */
    recovered.push({
      subBatchId: planId,
      runId: payload.runId ?? null,
      abortedRunId: payload.recovery.abortedRunId,
      authorizationSha256: payload.recovery.authorizationSha256 ?? null,
      file: path.basename(file),
      fileSha256: sha256(raw),
    });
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
  /* T3：开始与结束诊断的实际身份必须一致（供应商/模型/HEAD/生成参数/索引）。 */
  const endIdent = identityOf({
    identity: { ...payload.identity, serverDiagnosticsAtStart: payload.identity?.serverDiagnosticsAtEnd },
  });
  for (const field of ["provider", "model", "head", "maxOutputTokens", "timeoutMs", "indexVersion", "configSha256", "engine"]) {
    if (ident[field] !== endIdent[field]) {
      errors.push(`${planId} 开始/结束身份不一致（${field}）：${String(ident[field])} vs ${String(endIdent[field])}`);
    }
  }
  /* 缺失字段不得默认当作合法：关键身份必须全部存在。 */
  for (const field of ["provider", "model", "head", "indexVersion", "configSha256", "engine", "keyFingerprint"]) {
    if (ident[field] === null || ident[field] === undefined || ident[field] === "") {
      errors.push(`${planId} 身份字段缺失：${field}`);
    }
  }
  /* B：Answer 子批开始/结束的实际索引都必须与冻结索引一致。 */
  if (payload.knowledgeMode === "answer") {
    const startIndex = payload?.identity?.serverDiagnosticsAtStart?.index ?? null;
    const endIndex = payload?.identity?.serverDiagnosticsAtEnd?.index ?? null;
    for (const [label, actual] of [
      ["开始", startIndex],
      ["结束", endIndex],
    ]) {
      if (!actual || actual.mode !== "formal") {
        errors.push(`${planId} ${label}实际索引缺失或不是正式索引`);
        continue;
      }
      if (actual.indexVersion !== ident.indexVersion) {
        errors.push(`${planId} ${label}实际索引版本与冻结不一致`);
      }
      if (ident.configSha256 && actual.retrievalConfigSha256 !== ident.configSha256) {
        errors.push(`${planId} ${label}实际索引配置指纹与冻结不一致`);
      }
      if (ident.engine && actual.retrievalEngine !== ident.engine) {
        errors.push(`${planId} ${label}实际索引引擎与冻结不一致`);
      }
    }
  }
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

/* 结算与账本：未知调用不得冒充已确认；实际调用量不得超过预留上限。 */
for (const [planId, payload] of bySubBatch) {
  const budget = payload?.budget ?? {};
  if (budget.confirmed !== true) errors.push(`${planId} 调用量未确认（budget.confirmed≠true）`);
  if (budget.accountingMode !== "server_delta") {
    errors.push(`${planId} 结算口径 ${String(budget.accountingMode)} 不是 server_delta（缺字段不得默认合法）`);
  }
  const cap = Number(manifests.get(planId)?.providerCallCap ?? 0);
  const reserved = Number(budget.reservedProviderCalls);
  const accounted = Number(budget.accountedProviderCalls);
  if (!Number.isFinite(reserved) || reserved <= 0) {
    errors.push(`${planId} 缺少预留调用数（不得按 0 处理）`);
  } else if (cap > 0 && reserved > cap) {
    errors.push(`${planId} 预留 ${reserved} 超过子批上限 ${cap}`);
  }
  if (!Number.isFinite(accounted) || accounted < 0) {
    errors.push(`${planId} 缺少实际调用数（不得按 0 处理）`);
  } else if (Number.isFinite(reserved) && accounted > reserved) {
    errors.push(`${planId} 实际调用 ${accounted} 超过预留 ${reserved}`);
  }
  const calls = Number(payload?.accounting?.providerHttpCalls);
  const scoredCalls = Number(payload?.accounting?.providerCallsAccounted);
  const serverCalls = Number(payload?.accounting?.providerCallsFromServer?.primary ?? 0) +
    Number(payload?.accounting?.providerCallsFromServer?.fallback ?? 0);
  if (!Number.isFinite(calls) || calls < 0) {
    errors.push(`${planId} accounting.providerHttpCalls 缺失（不得按 0 处理）`);
  }
  /* 权威口径：结算调用数 / 服务端计数；老记录的 providerHttpCalls 可能只数了 Agent 请求。 */
  if (Number.isFinite(accounted) && Number.isFinite(scoredCalls) && scoredCalls !== accounted) {
    errors.push(`${planId} providerCallsAccounted=${scoredCalls} ≠ 结算 ${accounted}`);
  }
  if (Number.isFinite(scoredCalls) && Number.isFinite(serverCalls) && serverCalls > 0 && scoredCalls !== serverCalls) {
    errors.push(`${planId} providerCallsAccounted=${scoredCalls} ≠ 服务端计数 ${serverCalls}`);
  }
  if (Number.isFinite(calls) && Number.isFinite(scoredCalls) && calls !== scoredCalls) {
    /* 历史记录只有按请求计数的旧字段：留下"绑定原始文件指纹"的对账证据，不否决整批。 */
    reconciliations.push({
      subBatchId: planId,
      runId: payload.runId ?? null,
      fileSha256: provenance.find((item) => item.subBatchId === planId)?.fileSha256 ?? null,
      providerHttpCalls: calls,
      providerCallsAccounted: scoredCalls,
      providerCallsFromServer: payload?.accounting?.providerCallsFromServer ?? null,
      reason: "legacy_providerHttpCalls_counts_agent_requests",
    });
  }
  const unknownUsageCount = Number(payload?.accounting?.unknownUsage ?? 0);
  if (unknownUsageCount > 0) {
    if (!allowPartialUsage || payload?.accounting?.providerCallsConfirmed !== true) {
      errors.push(`${planId} 存在未知用量样本（不得计入已确认）`);
    } else {
      partialUsageEntries.push({
        subBatchId: planId,
        count: unknownUsageCount,
        providerCallsConfirmed: true,
        reason: "partial_token_usage_calls_confirmed",
      });
    }
  }
}

/* 完整性：按真实冻结题组映射逐条核对。 */
const merged = {};
for (const mode of PLAN_SCOPE) {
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
    /* 汇总 Provider 总量只采用"确认结算值"；旧字段 providerHttpCalls 不再累加。 */
    const settledCalls = Number(acc.providerCallsAccounted);
    if (!Number.isFinite(settledCalls) || acc.providerCallsConfirmed !== true) {
      errors.push(`${manifest.subBatchId} 缺少确认结算的 Provider 调用数（不得默认合法）`);
    } else {
      if (Number(acc.providerCallsFromServer?.primary) + Number(acc.providerCallsFromServer?.fallback) === settledCalls) {
        accounting.providerPrimaryCalls += Number(acc.providerCallsFromServer.primary) - Number(acc.providerPrimaryCalls ?? 0);
        accounting.providerFallbackCalls += Number(acc.providerCallsFromServer.fallback) - Number(acc.providerFallbackCalls ?? 0);
      }
      accounting.providerHttpCalls = (accounting.providerHttpCalls ?? 0) - Number(acc.providerHttpCalls ?? 0) + settledCalls;
    }
    const expectedInBatch = new Set(manifest.questionIds);
    for (const row of payload.results ?? []) {
      const round = Number(row.repeat);
      if (!Number.isInteger(round) || round < 1 || round > PLAN_ROUNDS || round !== Number(manifest.globalRound)) {
        badRounds.push(`${row.id}#${row.repeat}`);
        continue;
      }
      if (!expectedInBatch.has(row.id)) {
        unexpected.push(`${row.id}#r${round}（不在 ${manifest.subBatchId} 清单）`);
        continue;
      }
      if (row.mode !== manifest.mode) badMode.push(`${row.id}#r${round}:${String(row.mode)}`);
      const frozenGroup = universe.groupOf.get(String(row.id));
      /* 未见集组名的历史/接线写法都接受：`unseen`（运行器当前口径）、`unseenV2`（v2 历史
         合并）与 `unseenV3`（v3 接线口径）。除此之外的组名一律按错组拒绝。 */
      const groupMatches =
        frozenGroup === row.group ||
        (frozenGroup === "unseen" && (row.group === "unseenV2" || row.group === "unseenV3"));
      if (!frozenGroup || !groupMatches) {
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
    repeat: PLAN_ROUNDS,
    acceptanceProfile: ACCEPTANCE_PROFILE,
    rounds: PLAN_ROUNDS,
    groupScope: PLAN_SCOPE,
    supersedes: PLAN_ROUNDS === 1 ? planIndex.supersedes ?? "822x3" : null,
    notEquivalentToThreeRounds: PLAN_ROUNDS === 1,
    groups: planIndex.groupOrder ?? ["core", "regression", "unseen", "defect", "negative"],
    limit: null,
    smoke: false,
    /* T3：合成标记由输入传递，不能因为省略 --synthetic 就升级为正式结果。 */
    synthetic: cliSynthetic || syntheticInputs.some(Boolean),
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
    partialUsage: partialUsageEntries.filter((item) =>
      modeManifests.some((manifest) => manifest.subBatchId === item.subBatchId),
    ),
    groupCounts,
    /* 历史计数差异的对账证据（绑定原始文件指纹），随汇总输出留档。 */
    reconciliation: reconciliations.filter((item) =>
      modeManifests.some((manifest) => manifest.subBatchId === item.subBatchId),
    ),
    /* 零调用中止记录与恢复授权：作为异常证据保留，不参与样本计数。 */
    recovery: recoveryAuthorization
      ? {
          authorizationSha256: recoveryAuthorization.sha256,
          abortedRunId: recoveryAuthorization.abortedRunId,
          abortedEvidence: abortedEvidence.filter((item) =>
            modeManifests.some((manifest) => manifest.subBatchId === item.subBatchId),
          ),
          consumedBy: recovered.filter((item) =>
            modeManifests.some((manifest) => manifest.subBatchId === item.subBatchId),
          ),
        }
      : null,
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
const totalActual = PLAN_SCOPE.reduce((sum, mode) => sum + (merged[mode]?.results.length ?? 0), 0);
const allComplete = PLAN_SCOPE.every((mode) => merged[mode]?.integrity.complete === true) && errors.length === 0;

/* 恢复授权必须与"一份中止证据 + 一份恢复结果"严格成对。 */
if (recoveryAuthorization) {
  if (abortedEvidence.length !== 1) {
    errors.push(`恢复授权要求恰好 1 份原始中止证据，实际 ${abortedEvidence.length} 份`);
  }
  if (recovered.length !== 1) {
    errors.push(`恢复授权要求恰好 1 份恢复结果，实际 ${recovered.length} 份`);
  }
  if (abortedEvidence.length === 1 && recovered.length === 1) {
    if (abortedEvidence[0].subBatchId !== recovered[0].subBatchId) {
      errors.push("中止证据与恢复结果的子批不一致，配对失败");
    }
    if (recovered[0].abortedRunId !== abortedEvidence[0].runId) {
      errors.push("恢复结果未绑定到同一中止 runId，配对失败");
    }
  }
  if (errors.length > 0) {
    for (const mode of PLAN_SCOPE) {
      if (!merged[mode]) continue;
      merged[mode].integrity.complete = false;
      merged[mode].status = "INCOMPLETE";
    }
  }
}

console.log(
  `[merge] overall ${allComplete && errors.length === 0 ? "COMPLETE" : "INCOMPLETE"} samples=${totalActual}/${totalExpected} errors=${errors.length}`,
);
for (const error of errors.slice(0, 10)) console.error(`  ERROR ${error}`);
if (!(allComplete && errors.length === 0)) process.exitCode = 1;
