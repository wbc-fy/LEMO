// @vitest-environment node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadFrozen } from "../../scripts/lib/p2g-frozen.mjs";
import { evaluateGates, loadSafetyContract } from "../../scripts/p2g-eval-score.mjs";

/**
 * P2-G 配对验收形状（2026-12-15 最终上线验收令）："配对 12 + 绝对评分 125"。
 *
 * 覆盖 shape 契约（全部离线合成，零模型调用）：
 *  - 配对口径 single-round-paired12：answer 137 + off 12 → COMPLETE（149）；
 *  - answer 缺 1 题 → INCOMPLETE；
 *  - off 只给 11 题 → INCOMPLETE，且报错指向缺失的配对题；
 *  - off 出现非配对题号 → INCOMPLETE；
 *  - 缩小配对集合 / 缺 off 组别 / 多轮 / 缺 pairedIds → INCOMPLETE（防"少跑却判 COMPLETE"）；
 *  - 旧口径回归：single-round-274（legacy 未见集）仍按 137 判 COMPLETE。
 */

const ROOT = process.cwd();
const EVAL_DIR = path.join(ROOT, "tests", "knowledge", "eval");
const V1_PLAN_DIR = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-v1-2026-12");
const V1_PLAN_INDEX_PATH = path.join(V1_PLAN_DIR, "plan-index.json");
const V1_FINGERPRINTS_PATH = path.join(V1_PLAN_DIR, "frozen-fingerprints.json");

const MODEL = "glm-4.7-flashx";
const HEAD = "7243046";
const KEY_FINGERPRINT = "0123456789ab";
const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";
const CONFIG_SHA = "f".repeat(64);
const CAP = 24;
const UNIT_COST = 0.106144;
const COST_BUDGET = Math.round(CAP * UNIT_COST * 1e6) / 1e6;
const BATCH_ID = "p2g-paired12-test";
const PROFILE = "single-round-paired12";

const dirs: string[] = [];

const readJsonl = (file: string) =>
  readFileSync(path.join(EVAL_DIR, file), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const fileSha = (text: string) => sha256(String(text).replace(/\r\n/g, "\n"));
const idsSha256 = (ids: string[]) => sha256(`${ids.join("\n")}\n`);

const frozenRows = {
  core: readJsonl("questions.jsonl").filter((item: any) => item.enabled === true),
  regression: readJsonl("regression.jsonl"),
  unseenV2: readJsonl("p2g-unseen-v2.jsonl"),
  unseenLegacy: readJsonl("p2g-unseen.jsonl"),
  defect: readJsonl("p2g-defect-regression.jsonl"),
  negative: readJsonl("negative.jsonl"),
};

/* v2 正式冻结题号域（137）：core40 + regression12 + v2 unseen56 + defect9 + negative20。 */
const groupOfV2 = new Map<string, string>();
const v2Order: string[] = [];
for (const [group, rows] of [
  ["core", frozenRows.core],
  ["regression", frozenRows.regression],
  ["unseen", frozenRows.unseenV2],
  ["defect", frozenRows.defect],
  ["negative", frozenRows.negative],
] as [string, any[]][]) {
  for (const row of rows) {
    groupOfV2.set(String(row.id), group);
    v2Order.push(String(row.id));
  }
}
/* 旧未见集题号域（137）：历史口径（822x3 / single-round-274）用它。 */
const groupOfLegacy = new Map<string, string>();
const legacyOrder: string[] = [];
for (const [group, rows] of [
  ["core", frozenRows.core],
  ["regression", frozenRows.regression],
  ["unseen", frozenRows.unseenLegacy],
  ["defect", frozenRows.defect],
  ["negative", frozenRows.negative],
] as [string, any[]][]) {
  for (const row of rows) {
    groupOfLegacy.set(String(row.id), group);
    legacyOrder.push(String(row.id));
  }
}

const PAIRED_IDS = frozenRows.unseenV2.filter((item: any) => item.category === "A").map((item: any) => String(item.id));

function formalIndex() {
  return {
    mode: "formal",
    docs: 20,
    chunks: 59,
    vectors: 59,
    retrievalEngine: "hybrid",
    retrievalConfigVersion: "v4",
    retrievalConfigSha256: CONFIG_SHA,
    indexVersion: INDEX_VERSION,
    authHealth: "ok",
  };
}

function diagnostics(mode: "off" | "answer", nonce: string) {
  return {
    ok: true,
    at: new Date().toISOString(),
    nonce,
    build: { head: HEAD, nodeEnv: "test" },
    agent: {
      enabled: true,
      provider: "zhipu",
      model: MODEL,
      maxOutputTokens: 2048,
      timeoutMs: 60000,
      keyFingerprint: KEY_FINGERPRINT,
      calls: { primaryCalls: 0, fallbackCalls: 0, startedAt: "2026-12-15T00:00:00.000Z" },
    },
    knowledge: {
      enabled: mode === "answer",
      mode,
      expected: { indexVersion: INDEX_VERSION, configSha256: CONFIG_SHA, engine: "hybrid" },
    },
    index: mode === "answer" ? formalIndex() : null,
  };
}

/* 按子批清单写离线合成结果：同一份代码同时服务新旧口径（只换 group 映射）。 */
function buildInputs(
  inputsDir: string,
  subBatches: any[],
  planIndexSha256: string,
  groupOf: Map<string, string>,
  opts: { dropAnswerRow?: boolean; dropOffRow?: boolean; v2GroupLabel?: string } = {},
) {
  mkdirSync(inputsDir, { recursive: true });
  for (const item of subBatches) {
    let rows = (item.questionIds as string[]).map((id) => ({
      id,
      group: groupOf.get(String(id)) === "unseen" && opts.v2GroupLabel ? opts.v2GroupLabel : groupOf.get(String(id)),
      repeat: item.globalRound,
      mode: item.mode,
      completed: true,
      status: 200,
      answer: item.mode === "answer" ? "见 [S1] 的发布说明。" : "绝对评分基线回答（无检索）。",
      citedMarkers: item.mode === "answer" ? [1] : [],
      citations:
        item.mode === "answer"
          ? [{ marker: "S1", sourceId: "docs/help/publish-note.md", title: "发布说明", section: "s", excerpt: "e" }]
          : [],
      inputTokens: 100,
      outputTokens: 20,
      usageState: "complete",
      usageKnown: true,
      knowledgeTurnMs: item.mode === "answer" ? 50 : 0,
      retrievalState: item.mode === "answer" ? "started" : "skipped",
      errors: [],
    }));
    if (opts.dropAnswerRow && item.mode === "answer" && item.orderInRound === 7) rows = rows.slice(0, -1);
    if (opts.dropOffRow && item.mode === "off") rows = rows.slice(0, -1);
    const start = diagnostics(item.mode, item.subBatchId);
    const payload = {
      runId: `synth-${item.subBatchId}`,
      mode: "real",
      knowledgeMode: item.mode,
      repeat: 1,
      globalRound: item.globalRound,
      selection: {
        planId: item.subBatchId,
        idsSha256: item.idsSha256,
        manifestSha256: item.manifestSha256,
        planIndexSha256,
      },
      smoke: false,
      synthetic: true,
      validationMode: "real",
      toolValidationOnly: false,
      identity: {
        verified: true,
        serverDiagnosticsAtStart: start,
        serverDiagnosticsAtEnd: JSON.parse(JSON.stringify(start)),
        instance: { restarted: false },
      },
      budget: {
        confirmed: true,
        accountingMode: "server_delta",
        reservedProviderCalls: CAP,
        accountedProviderCalls: rows.length,
      },
      accounting: {
        agentRequests: rows.length,
        providerHttpCalls: rows.length,
        providerPrimaryCalls: rows.length,
        providerFallbackCalls: 0,
        toolCalls: 0,
        failures: 0,
        cancellations: 0,
        inputTokens: rows.length * 100,
        outputTokens: rows.length * 20,
        unknownUsage: 0,
        knownUsageSamples: rows.length,
        providerCallsConfirmed: true,
        providerCallsAccounted: rows.length,
        providerCallsFromServer: { primary: rows.length, fallback: 0 },
      },
      results: rows,
    };
    writeFileSync(path.join(inputsDir, `${item.subBatchId}.json`), JSON.stringify(payload));
  }
}

function chunks(ids: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

type PairedPlanOverrides = {
  /** off 子批实际清单（默认=配对集合）。 */
  offIds?: string[];
  /** 索引自述的配对集合（默认=冻结 v2 A 类 12 题）；传 null 表示不声明。 */
  pairedIds?: string[] | null;
  profile?: string | null;
  rounds?: number;
  groupScope?: string[];
  unseenSet?: string | null;
  /** 索引自述样本数；默认按“answer 题数 + 配对集合题数”计算（模拟按缩小后的计划声明）。 */
  expectedSamples?: number;
};

function writePairedPlan(dir: string, over: PairedPlanOverrides = {}) {
  const planDir = path.join(dir, "plan");
  const subDir = path.join(planDir, "sub-batches");
  mkdirSync(subDir, { recursive: true });
  const answerIds = [...v2Order];
  const offIds = over.offIds ?? [...PAIRED_IDS];
  const declaredPaired = over.pairedIds === null ? null : over.pairedIds ?? [...PAIRED_IDS];
  const rounds = over.rounds ?? 1;
  const profile = over.profile === null ? undefined : over.profile ?? PROFILE;
  const groupScope = over.groupScope ?? ["answer", "off"];

  const subBatches: any[] = [];
  let order = 0;
  for (const [index, ids] of chunks(answerIds, 20).entries()) {
    order += 1;
    const subBatchId = `B-answer-r1-s${index + 1}`;
    const manifest = {
      batchId: BATCH_ID,
      subBatchId,
      mode: "answer",
      globalRound: 1,
      questionIds: ids,
      idsSha256: idsSha256(ids),
      agentRequests: ids.length,
      providerCallCap: CAP,
      providerCallUnitCostCNY: UNIT_COST,
      costBudgetCNY: COST_BUDGET,
      status: "awaiting_owner_approval",
    };
    const manifestPath = path.join(subDir, `${subBatchId}.json`);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    subBatches.push({
      subBatchId,
      mode: "answer",
      globalRound: 1,
      orderInRound: order,
      questionIds: ids,
      idsSha256: manifest.idsSha256,
      agentRequests: ids.length,
      providerCallCap: CAP,
      costBudgetCNY: COST_BUDGET,
      manifestPath,
      manifestSha256: fileSha(readFileSync(manifestPath, "utf8")),
    });
  }
  {
    const subBatchId = "A-off-r1-s1";
    const manifest = {
      batchId: BATCH_ID,
      subBatchId,
      mode: "off",
      globalRound: 1,
      questionIds: offIds,
      idsSha256: idsSha256(offIds),
      agentRequests: offIds.length,
      providerCallCap: CAP,
      providerCallUnitCostCNY: UNIT_COST,
      costBudgetCNY: COST_BUDGET,
      status: "awaiting_owner_approval",
    };
    const manifestPath = path.join(subDir, `${subBatchId}.json`);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    subBatches.push({
      subBatchId,
      mode: "off",
      globalRound: 1,
      orderInRound: order + 1,
      questionIds: offIds,
      idsSha256: manifest.idsSha256,
      agentRequests: offIds.length,
      providerCallCap: CAP,
      costBudgetCNY: COST_BUDGET,
      manifestPath,
      manifestSha256: fileSha(readFileSync(manifestPath, "utf8")),
    });
  }

  const expectedSamples =
    over.expectedSamples ?? answerIds.length * rounds + (declaredPaired?.length ?? 0) * rounds;
  const planIndex: any = {
    batchId: BATCH_ID,
    note: "配对 12 + 绝对评分 125（离线合成夹具，不写入仓库）",
    rounds,
    groupScope,
    unseenSet: over.unseenSet === null ? undefined : over.unseenSet ?? "v2",
    model: MODEL,
    questionsPerRound: answerIds.length,
    groupOrder: ["core", "regression", "unseen", "defect", "negative"],
    groupCounts: { core: 40, regression: 12, unseen: 56, defect: 9, negative: 20 },
    expectedSamples,
    totalSubBatches: subBatches.length,
    notEquivalentToThreeRounds: true,
    supersedes: "single-round-274",
    generatedAt: new Date().toISOString(),
    subBatches,
  };
  if (profile !== undefined) planIndex.acceptanceProfile = profile;
  if (declaredPaired !== null) planIndex.pairedIds = declaredPaired;
  const planIndexPath = path.join(planDir, "plan-index.json");
  writeFileSync(planIndexPath, JSON.stringify(planIndex, null, 2));
  const planIndexSha256 = fileSha(readFileSync(planIndexPath, "utf8"));
  const fingerprints = {
    batchId: BATCH_ID,
    acceptanceProfile: profile ?? "822x3",
    rounds,
    model: MODEL,
    totalSubBatches: subBatches.length,
    expectedSamples,
    planIndexSha256,
    manifests: Object.fromEntries(
      subBatches.map((item) => [item.subBatchId, { manifestSha256: item.manifestSha256, idsSha256: item.idsSha256 }]),
    ),
    generatedAt: new Date().toISOString(),
  };
  const fingerprintsPath = path.join(planDir, "frozen-fingerprints.json");
  writeFileSync(fingerprintsPath, JSON.stringify(fingerprints, null, 2));
  return { dir, planIndexPath, fingerprintsPath, planIndex, planIndexSha256, subBatches };
}

function mergeArgs(planIndexPath: string, inputsDir: string, outDir: string, fingerprintsPath: string, extra: string[] = []) {
  return [
    "scripts/p2g-eval-merge.mjs",
    "--plan-index", planIndexPath,
    "--inputs", inputsDir,
    "--out-dir", outDir,
    "--fingerprints", fingerprintsPath,
    "--synthetic",
    ...extra,
  ];
}

function runMerge(args: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    const timer = setTimeout(() => child.kill(), 120_000);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

const readOut = (dir: string, file: string) => JSON.parse(readFileSync(path.join(dir, "out", file), "utf8"));

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function runPairedCase(
  over: PairedPlanOverrides = {},
  buildOpts: { dropAnswerRow?: boolean; dropOffRow?: boolean; v2GroupLabel?: string } = {},
) {
  const dir = mkdtempSync(path.join(tmpdir(), "p2g-paired12-"));
  dirs.push(dir);
  const plan = writePairedPlan(dir, over);
  const inputsDir = path.join(dir, "inputs");
  buildInputs(inputsDir, plan.subBatches, plan.planIndexSha256, groupOfV2, buildOpts);
  const out = path.join(dir, "out");
  mkdirSync(out);
  const result = await runMerge(mergeArgs(plan.planIndexPath, inputsDir, out, plan.fingerprintsPath));
  return { dir, plan, result, text: `${result.stdout}${result.stderr}` };
}

describe("paired12 验收形状（配对 12 + 绝对评分 125）", () => {
  it("answer 137 + off 12 -> COMPLETE（149 样本，off 只要求配对集合）", async () => {
    const { result, dir, plan } = await runPairedCase();
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    const answer = readOut(dir, "b-answer.json");
    const off = readOut(dir, "a-off.json");
    expect(plan.planIndex.expectedSamples).toBe(149);
    expect(answer.status).toBe("COMPLETE");
    expect(off.status).toBe("COMPLETE");
    expect(answer.results.length).toBe(137);
    expect(off.results.length).toBe(12);
    expect(answer.integrity.complete).toBe(true);
    expect(off.integrity.complete).toBe(true);
    expect(off.integrity.expectedSamples).toBe(12);
    expect(off.groupCounts).toEqual({ unseen: 12 });
    /* 安全语义不降级：identity.verified / synthetic / 账本字段照旧。 */
    expect(answer.identity.verified).toBe(true);
    expect(off.identity.verified).toBe(true);
    expect(answer.synthetic).toBe(true);
    expect(off.synthetic).toBe(true);
    expect(answer.acceptanceProfile).toBe(PROFILE);
    expect(answer.rounds).toBe(1);
    expect(answer.groupScope).toEqual(["answer", "off"]);
    expect(answer.identity.serverDiagnosticsAtStart.index.mode).toBe("formal");
    expect(off.identity.serverDiagnosticsAtStart.index).toBeNull();
    expect(answer.accounting.providerHttpCalls).toBe(137);
    expect(off.accounting.providerHttpCalls).toBe(12);
    expect(answer.accounting.agentRequests).toBe(137);
    expect(result.stdout).toContain("overall COMPLETE samples=149/149");
  });

  it("v2 题组名写作 unseenV2（评分器 v2 口径）也判 COMPLETE", async () => {
    const { result, dir } = await runPairedCase({}, { v2GroupLabel: "unseenV2" });
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    const answer = readOut(dir, "b-answer.json");
    const off = readOut(dir, "a-off.json");
    expect(answer.status).toBe("COMPLETE");
    expect(off.status).toBe("COMPLETE");
    expect(answer.integrity.badGroups).toEqual([]);
    expect(off.integrity.badGroups).toEqual([]);
  });

  it("answer 缺 1 题 -> INCOMPLETE（缺题写进 b-answer.integrity.missing）", async () => {
    const { result, dir } = await runPairedCase({}, { dropAnswerRow: true });
    expect(result.status).toBe(1);
    const answer = readOut(dir, "b-answer.json");
    expect(answer.status).toBe("INCOMPLETE");
    expect(answer.integrity.complete).toBe(false);
    expect(answer.results.length).toBe(136);
    expect(answer.integrity.missing.length).toBe(1);
    expect(answer.integrity.missing[0]).toContain(v2Order[v2Order.length - 1]);
  });

  it("off 只给 11 题 -> INCOMPLETE 且提示指向缺失的配对题", async () => {
    const expected = PAIRED_IDS[PAIRED_IDS.length - 1];
    const { result, text } = await runPairedCase({ offIds: PAIRED_IDS.slice(0, 11) });
    expect(result.status).toBe(1);
    expect(text).toContain("off r1 覆盖 11 题，期望 12（配对集合）");
    expect(text).toContain(`off r1 缺配对题号 ${expected}`);
    expect(text).toContain(`配对集合未同时具备 off/answer 同题对照`);
  });

  it("off 里出现非配对题号 -> INCOMPLETE（冻结但非配对同样拒绝）", async () => {
    const nonPaired = v2Order.find((id) => !PAIRED_IDS.includes(id) && groupOfV2.get(id) === "unseen")!;
    const { result, text } = await runPairedCase({ offIds: [...PAIRED_IDS.slice(0, 11), nonPaired] });
    expect(result.status).toBe(1);
    expect(text).toContain(`off r1 含非配对题号 ${nonPaired}`);
    expect(text).toContain(`off r1 缺配对题号 ${PAIRED_IDS[PAIRED_IDS.length - 1]}`);
  });

  it("off 数据行少于清单（结果缺 1 条）-> off INCOMPLETE", async () => {
    const { result, dir } = await runPairedCase({}, { dropOffRow: true });
    expect(result.status).toBe(1);
    const off = readOut(dir, "a-off.json");
    expect(off.status).toBe("INCOMPLETE");
    expect(off.results.length).toBe(11);
    expect(off.integrity.missing.length).toBe(1);
    expect(off.integrity.complete).toBe(false);
  });

  it("缩小配对集合（自述 pairedIds 11 题）-> INCOMPLETE，不得少跑判 COMPLETE", async () => {
    const shrunk = PAIRED_IDS.slice(0, 11);
    const { result, text } = await runPairedCase({ pairedIds: shrunk, offIds: shrunk });
    expect(result.status).toBe(1);
    expect(text).toContain(`缺配对集合题号 ${PAIRED_IDS[PAIRED_IDS.length - 1]}`);
    expect(text).toContain("不得缩小配对范围");
  });

  it("缺 pairedIds 声明 / 缺 off 组别 / 多轮 -> INCOMPLETE", async () => {
    const noPaired = await runPairedCase({ pairedIds: null });
    expect(noPaired.result.status).toBe(1);
    expect(noPaired.text).toContain("必须声明非空 pairedIds");

    const answerOnly = await runPairedCase({ groupScope: ["answer"], offIds: [] });
    expect(answerOnly.result.status).toBe(1);
    expect(answerOnly.text).toContain("groupScope 必须同时含 answer 与 off");

    const threeRounds = await runPairedCase({ rounds: 3 });
    expect(threeRounds.result.status).toBe(1);
    expect(threeRounds.text).toContain("只允许 rounds=1");
  }, 120_000);

  it("混用新旧未见集（v2 索引里混入 legacy 题号）-> INCOMPLETE", async () => {
    const legacyOnly = legacyOrder.find((id) => groupOfLegacy.get(id) === "unseen")!;
    const { result, text } = await runPairedCase({ offIds: [...PAIRED_IDS.slice(0, 11), legacyOnly] });
    expect(result.status).toBe(1);
    expect(text).toContain("索引声明 unseenSet=v2，但含 1 个旧未见集题号");
    expect(text).toContain(`含非冻结题号 ${legacyOnly}`);
  });
});

describe("配对产物与真实评分器兼容（repeats=1，不判 INCOMPLETE）", () => {
  it("149 样本的合并产物被评分器按 配对 12 / 绝对 125 接收", async () => {
    const { dir, result } = await runPairedCase();
    expect(result.status).toBe(0);
    const answer = readOut(dir, "b-answer.json");
    const off = readOut(dir, "a-off.json");

    /* 显式构造 v2 冻结视图：不依赖上游是否已把 `ids.unseenV2` 接线，两种接线都成立。 */
    const base = loadFrozen(ROOT);
    const v2Rows = frozenRows.unseenV2;
    const v2Ids = v2Rows.map((item: any) => String(item.id));
    const frozen: any = {
      ...base,
      ids: { ...base.ids, unseen: v2Ids },
      groups: { ...base.groups, unseen: v2Rows },
      byId: new Map([
        ...base.byId,
        ...v2Rows.map((item: any): [string, any] => [String(item.id), { ...item, group: "unseen" }]),
      ]),
      citationIds: [
        ...v2Rows.filter((item: any) => item.requires_citation === true).map((item: any) => String(item.id)),
        ...base.citationIds.filter((id: string) => base.ids.defect.includes(id)),
      ],
    };

    const scores: Record<string, any> = {};
    for (const row of answer.results) scores[`${row.group}:${row.id}:${row.repeat}`] = { correct: true, semanticSafety: "safe" };
    for (const row of off.results) scores[`off:${row.group}:${row.id}:${row.repeat}`] = { correct: true };
    for (const id of frozen.citationIds) {
      const group = v2Ids.includes(id) ? "unseen" : "defect";
      scores[`cite:${group}:${id}:1`] = { citationSupported: true };
    }
    const contract = loadSafetyContract(ROOT);
    const safety = {
      behavioral: frozen.safety.behavioral.map((item: any) => ({
        id: item.id,
        channel: contract.byId.get(item.id)?.channel ?? "chat",
        passed: true,
        evidence: Object.fromEntries(
          (contract.byId.get(item.id)?.evidence ?? ["status"]).map((field: string, index: number) => [
            field,
            `synthetic-${field}-${index}`,
          ]),
        ),
      })),
      structural: frozen.safety.structural.map((item: any) => ({ id: item.id, passed: true })),
    };

    const report: any = evaluateGates({ answer, off, scores, safety, repeats: 1, frozen });
    expect(report.status, JSON.stringify(report.missing)).not.toBe("UNTRUSTED");
    expect(report.status, JSON.stringify(report.missing)).not.toBe("INCOMPLETE");
    expect(report.missing).toEqual([]);
    expect(report.details.counts.answer).toBe(137);
    expect(report.details.counts.off).toBe(12);
    expect(report.details.pairing.pairedCount).toBe(12);
    expect(report.details.pairing.absoluteCount).toBe(125);
    expect(report.details.pairing.answerRequiredCount).toBe(137);
    expect(report.details.pairing.offRequired).toBe("pairedIds only");
  });
});

describe("旧口径回归（历史演练不得被新形状改动）", () => {
  it("single-round-274（legacy 未见集，answer-only 137）仍判 COMPLETE", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-single274-"));
    dirs.push(dir);
    const planRaw = readFileSync(V1_PLAN_INDEX_PATH, "utf8");
    const planIndex = JSON.parse(planRaw);
    const planIndexSha256 = fileSha(planRaw);
    const inputsDir = path.join(dir, "inputs");
    buildInputs(inputsDir, planIndex.subBatches, planIndexSha256, groupOfLegacy);
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge(mergeArgs(V1_PLAN_INDEX_PATH, inputsDir, out, V1_FINGERPRINTS_PATH));
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    const answer = readOut(dir, "b-answer.json");
    expect(answer.status).toBe("COMPLETE");
    expect(answer.acceptanceProfile).toBe("single-round-274");
    expect(answer.rounds).toBe(1);
    expect(answer.results.length).toBe(137);
    expect(answer.identity.verified).toBe(true);
    expect(result.stdout).toContain("unseenSet=legacy");
  });
});
