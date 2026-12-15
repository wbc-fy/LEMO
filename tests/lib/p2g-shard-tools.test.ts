// @vitest-environment node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { checkFormalPlan, checkFrozenFilesClean, checkRound, checkSubBatchReuse, idsSha256, loadGroups, selectRows } from "../../scripts/p2g-eval-runner.mjs";
import { loadFrozen } from "../../scripts/lib/p2g-frozen.mjs";
import { evaluateGates, loadSafetyContract } from "../../scripts/p2g-eval-score.mjs";

/**
 * Formal eval shard tools (fake web / offline synthetic only).
 * T1: A/B index compatibility through the real scorer (Off index=null, Answer formal 20/59/59 hybrid v4).
 * T2: manifest + external fingerprint binding, zero-call on any mismatch.
 * T3: merge integrity, identity, settlement, synthetic marker propagation.
 */

const ROOT = process.cwd();
const HEAD = "abc1234";
const FINGERPRINT = "0123456789ab";
const INSTANCE_START = "2026-12-11T00:00:00.000Z";
const EVAL_DIR = path.join(ROOT, "tests", "knowledge", "eval");
const PLAN_DIR = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12");
const PLAN_INDEX_PATH = path.join(PLAN_DIR, "plan-index.json");
const FINGERPRINTS_PATH = path.join(PLAN_DIR, "frozen-fingerprints.json");
const BATCH_ID = "p2g-formal-flashx";
const MODEL = "glm-4.7-flashx";
const UNIT_COST = 0.106144;
const CAP = 24;
const CAP_BUDGET = Math.round(CAP * UNIT_COST * 1e6) / 1e6;
const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";
const CONFIG_SHA = "f".repeat(64);

const MSG_MODEL_MISMATCH = "\u6a21\u578b\u4e0d\u4e00\u81f4";
const MSG_IDENTITY_DRIFT = "\u5f00\u59cb/\u7ed3\u675f\u8eab\u4efd\u4e0d\u4e00\u81f4";
const MSG_RESERVED_MISSING = "\u7f3a\u5c11\u9884\u7559\u8c03\u7528\u6570";
const MSG_UNKNOWN_USAGE = "\u672a\u77e5\u7528\u91cf";
const MSG_RESTARTED = "\u5b9e\u4f8b\u91cd\u542f";
const MSG_NO_SYNTHETIC = "\u7f3a\u5c11 synthetic \u6807\u8bb0";
const MSG_MANIFEST_SHA = "\u6e05\u5355\u6587\u4ef6 SHA-256";
const MSG_SYNTHETIC_NOTE = "\u79bb\u7ebf\u5408\u6210\u6f14\u7ec3";

let server: Server | null = null;
let base = "";
let chatCount = 0;
let dirs: string[] = [];
const ORIGINAL = { ...process.env };

const readJsonl = (file: string) =>
  readFileSync(path.join(EVAL_DIR, file), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
/* 冻结文件指纹按 LF 归一化（与 runner/merge 一致，避免 CRLF 检出漂移）。 */
const fileSha = (text: string) => sha256(String(text).replace(/\r\n/g, "\n"));

const frozenFiles = {
  core: () => readJsonl("questions.jsonl").filter((item) => item.enabled === true),
  regression: () => readJsonl("regression.jsonl"),
  unseen: () => readJsonl("p2g-unseen.jsonl"),
  defect: () => readJsonl("p2g-defect-regression.jsonl"),
  negative: () => readJsonl("negative.jsonl"),
};
const frozenGroupOf = new Map<string, string>();
for (const [group, load] of Object.entries(frozenFiles)) {
  for (const item of load()) frozenGroupOf.set(String(item.id), group);
}
const frozen = loadFrozen(ROOT);
/* 2026-12-15：`unseen` 组已换成 v2 冻结集（56 题）；本文件校验的 822 计划产物属历史回归资产。
   评分器只认 v2 冻结集，所以这里显式构造"旧集视图"，仅用于验证 merge+scorer 契约，
   不代表旧集可再次作为正式未见集（旧集已在 2026-12-14 正式轮烧毁）。 */
const legacyUnseenRows = frozenFiles.unseen();
const legacyFrozen = {
  ...frozen,
  ids: { ...frozen.ids, unseen: legacyUnseenRows.map((item: any) => String(item.id)) },
  groups: { ...frozen.groups, unseen: legacyUnseenRows },
  byId: new Map([
    ...frozen.byId,
    ...legacyUnseenRows.map((item: any) => [String(item.id), { ...item, group: "unseen" }] as [string, any]),
  ]),
  citationIds: [
    ...legacyUnseenRows.filter((item: any) => item.requires_citation === true).map((item: any) => String(item.id)),
    ...frozen.citationIds.filter((id: string) => frozen.ids.defect.includes(id)),
  ],
};
const planIndexRaw = readFileSync(PLAN_INDEX_PATH, "utf8");
const planIndex = JSON.parse(planIndexRaw);
const planIndexSha256 = fileSha(planIndexRaw);
const fingerprints = JSON.parse(readFileSync(FINGERPRINTS_PATH, "utf8"));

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

function diagnostics(mode: "off" | "answer") {
  return {
    ok: true,
    at: new Date().toISOString(),
    build: { head: HEAD, nodeEnv: "test" },
    agent: {
      enabled: true,
      provider: "zhipu",
      model: MODEL,
      fallbackModel: "",
      baseUrlHost: new URL(base).host,
      maxOutputTokens: 2048,
      timeoutMs: 60000,
      dailyLimit: 1000,
      globalDailyLimit: 1000,
      maxConcurrent: 2,
      keyConfigured: true,
      keyFingerprint: FINGERPRINT,
      keyScope: "test",
      calls: {
        primaryCalls: chatCount,
        fallbackCalls: 0,
        fallbackTriggered: 0,
        rateLimited: 0,
        transportErrors: 0,
        startedAt: INSTANCE_START,
      },
      evalBudget: { enabled: true, limit: CAP, used: 0, remaining: CAP, blocked: 0 },
    },
    knowledge: {
      enabled: mode === "answer",
      mode,
      baseUrlHost: mode === "answer" ? "127.0.0.1:8091" : null,
      timeoutMs: 1500,
      topK: 5,
      maxEvidenceTokens: 1500,
      expected: { configSha256: CONFIG_SHA, indexVersion: INDEX_VERSION, engine: "hybrid" },
    },
    index: mode === "answer" ? formalIndex() : null,
  };
}

function json(res: any, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function sse(res: any, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/api/collections/users/auth-with-password") return json(res, 200, { token: "fake-user-token" });
    if (url.pathname === "/api/agent/diagnostics") {
      return json(res, 200, diagnostics(chatCount > 0 ? "answer" : "off"));
    }
    if (url.pathname === "/api/collections/agent_usage_requests/records") {
      return json(res, 200, {
        items: [{ state: "settled", settleStatus: "done", inputTokens: 100, outputTokens: 20, knowledgeMetrics: null }],
      });
    }
    if (url.pathname === "/api/agent/chat") {
      chatCount += 1;
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      sse(res, "start", { conversationId: "fake-c1", remaining: 999 });
      sse(res, "text_delta", { text: "ok" });
      sse(res, "done", {});
      res.end();
      return;
    }
    json(res, 404, { ok: false });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", () => resolve()));
  const address = server!.address();
  if (!address || typeof address === "string") throw new Error("fake web port allocation failed");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

afterEach(() => {
  chatCount = 0;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL);
});

function makeEnv(ledger: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    LEMO_AI_API_KEY: "test-fake-key-0123456789abcdef",
    LEMO_INTERNAL_SECRET: "fake-internal-secret",
    LEMO_AI_FALLBACK_MODEL: "",
    P2G_EVAL_APPROVED: "1",
    P2G_EVAL_KEY_SCOPE: "test",
    P2G_EVAL_PROVIDER: "zhipu",
    P2G_EVAL_ACK_DOCS_EGRESS: "1",
    P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: FINGERPRINT,
    P2G_EVAL_LEDGER: ledger,
    P2G_EVAL_MAX_REQUESTS: "20",
    P2G_EVAL_MAX_PROVIDER_CALLS: String(CAP),
    P2G_EVAL_REQUEST_INTERVAL_MS: "30000",
    P2G_EVAL_PRICE_IN_PER_MTOK: "0.5",
    P2G_EVAL_PRICE_OUT_PER_MTOK: "3",
    P2G_EVAL_BUDGET_CNY: String(CAP_BUDGET),
    P2G_EVAL_BUDGET_APPROVED: "1",
    P2G_EXPECT_PROVIDER: "zhipu",
    P2G_EXPECT_MODEL: MODEL,
    P2G_EXPECT_HEAD: HEAD,
    P2G_EXPECT_MAX_OUTPUT_TOKENS: "2048",
    P2G_EXPECT_TIMEOUT_MS: "60000",
    P2G_EXPECT_INDEX_VERSION: INDEX_VERSION,
    P2G_EXPECT_CONFIG_SHA256: CONFIG_SHA,
    P2G_EXPECT_ENGINE: "hybrid",
    P2G_EVAL_WEB_URL: base,
    P2G_EVAL_PB_URL: base,
    P2G_EVAL_USER_HANDLE: "smoke@test.invalid",
    P2G_EVAL_USER_PASSWORD: "fake-password",
    P2G_EVAL_PB_SUPERUSER_TOKEN: "fake-super-token",
    ...extra,
  };
}

function runNode(args: string[], env: NodeJS.ProcessEnv, timeoutMs = 90_000) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

const runRunner = (args: string[], env: NodeJS.ProcessEnv) => runNode(["scripts/p2g-eval-runner.mjs", ...args], env);
const runMerge = (args: string[]) => runNode(["scripts/p2g-eval-merge.mjs", ...args], process.env);

function tempLedger(dir: string, authorized = 100, batchId = "shard-test"): string {
  const file = path.join(dir, "ledger.json");
  writeFileSync(file, JSON.stringify({ batchId, authorizedProviderCalls: authorized, used: 0, runs: [] }));
  return file;
}

/* Positive drill fixture: a self-consistent index + manifest + external fingerprints for 1 frozen id. */
function tempPlanTrio(dir: string, questionId: string) {
  const subBatchId = "A-off-r1-s1";
  const ids = [questionId];
  const manifest = {
    batchId: BATCH_ID,
    subBatchId,
    mode: "off",
    globalRound: 1,
    questionIds: ids,
    idsSha256: idsSha256(ids),
    agentRequests: 1,
    providerCallCap: CAP,
    providerCallUnitCostCNY: UNIT_COST,
    costBudgetCNY: CAP_BUDGET,
  };
  const manifestPath = path.join(dir, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const manifestSha256 = fileSha(readFileSync(manifestPath, "utf8"));
  const index = {
    batchId: BATCH_ID,
    model: MODEL,
    expectedSamples: 1,
    totalSubBatches: 1,
    subBatches: [
      {
        subBatchId,
        mode: "off",
        globalRound: 1,
        questionIds: ids,
        idsSha256: manifest.idsSha256,
        manifestSha256,
        agentRequests: 1,
        providerCallCap: CAP,
        costBudgetCNY: CAP_BUDGET,
      },
    ],
  };
  const indexPath = path.join(dir, "plan-index.json");
  writeFileSync(indexPath, JSON.stringify(index));
  const print = {
    batchId: BATCH_ID,
    model: MODEL,
    provider: "zhipu",
    providerCallUnitCostCNY: UNIT_COST,
    providerCallCapPerSubBatch: CAP,
    prices: { inputPerMTok: 0.5, outputPerMTok: 3 },
    authorizedBudgetCNY: CAP_BUDGET,
    totalSubBatches: 1,
    expectedSamples: 1,
    planIndexSha256: fileSha(readFileSync(indexPath, "utf8")),
    manifests: { [subBatchId]: { manifestSha256, idsSha256: manifest.idsSha256 } },
  };
  const printPath = path.join(dir, "fingerprints.json");
  writeFileSync(printPath, JSON.stringify(print));
  return { manifestPath, indexPath, printPath, manifest, print };
}

describe("T2 shard selection, round guard and external fingerprint binding", () => {
  const coreIds = frozenFiles.core().map((item) => item.id);
  const rows = coreIds.map((id) => ({ id, group: "core", question: id }));
  const manifest = JSON.parse(readFileSync(path.join(PLAN_DIR, "sub-batches", "A-off-r1-s1.json"), "utf8"));
  const baseEnv = makeEnv("x");

  const bind = (over: Record<string, any> = {}) =>
    checkFormalPlan({
      plan: manifest,
      planIndex,
      planIndexSha256,
      manifestSha256: planIndex.subBatches[0].manifestSha256,
      fingerprints,
      env: baseEnv,
      knowledgeMode: "off",
      round: 1,
      repeat: 1,
      intervalMs: 30000,
      ledger: { batchId: BATCH_ID },
      ...over,
    });

  it("mid-list ids, duplicate/unknown ids and illegal rounds are rejected", () => {
    const picked = coreIds.slice(21, 25);
    expect(selectRows({ rows, ids: picked, round: 1, mode: "off" }).rows.map((row: any) => row.id)).toEqual(picked);
    expect(selectRows({ rows, ids: ["no-such-id"] }).blockers.map((b: any) => b.code)).toContain("ids_unknown");
    expect(selectRows({ rows, ids: [coreIds[0], coreIds[0]] }).blockers.map((b: any) => b.code)).toContain("ids_duplicate");
    expect(selectRows({ rows, ids: [coreIds[0]], limit: 5 }).blockers.map((b: any) => b.code)).toContain(
      "ids_limit_conflict",
    );
    expect(checkRound({ round: 4, repeat: 1 }).blockers.map((b: any) => b.code)).toContain("round_invalid");
    expect(checkRound({ round: 2, repeat: 2 }).blockers.map((b: any) => b.code)).toContain("round_repeat_conflict");
  });

  it("--ids together with --plan still validates the plan", () => {
    const tampered = { ...manifest, idsSha256: "deadbeef" };
    expect(
      selectRows({ rows, ids: manifest.questionIds, plan: tampered, round: 1, mode: "off" }).blockers.map(
        (b: any) => b.code,
      ),
    ).toContain("plan_fingerprint_mismatch");
    expect(
      selectRows({ rows, ids: coreIds.slice(0, 5), plan: manifest, round: 1, mode: "off" }).blockers.map(
        (b: any) => b.code,
      ),
    ).toContain("plan_ids_mismatch");
    expect(selectRows({ rows, ids: manifest.questionIds, plan: manifest, round: 1, mode: "off" }).ok).toBe(true);
  });

  it("a legitimate frozen manifest passes all binding checks", () => {
    expect(bind().blockers.map((b: any) => b.code)).toEqual([]);
  });

  it("rejects missing plan-index/fingerprints, wrong sha256, limit conflict and unbound plan", () => {
    expect(bind({ planIndex: null }).blockers.map((b: any) => b.code)).toContain("plan_index_required");
    expect(bind({ fingerprints: null }).blockers.map((b: any) => b.code)).toContain("fingerprints_required");
    expect(bind({ limit: 5 }).blockers.map((b: any) => b.code)).toContain("plan_limit_conflict");
    expect(bind({ planIndexSha256: "0".repeat(64) }).blockers.map((b: any) => b.code)).toContain(
      "plan_index_sha256_mismatch",
    );
    expect(bind({ manifestSha256: "0".repeat(64) }).blockers.map((b: any) => b.code)).toContain(
      "manifest_sha256_mismatch",
    );
    const notFrozen = { ...manifest, subBatchId: "Z-unknown-r1-s1" };
    expect(bind({ plan: notFrozen }).blockers.map((b: any) => b.code)).toContain("manifest_not_frozen");
  });

  it("rejects wrong model/provider/unit price/cap and unauthorized overrides", () => {
    const cases: [Record<string, any>, string][] = [
      [{ env: { ...baseEnv, P2G_EXPECT_MODEL: "glm-4-flash" } }, "expect_model_mismatch"],
      [{ env: { ...baseEnv, P2G_EVAL_PROVIDER: "openai" } }, "provider_not_authorized"],
      [{ plan: { ...manifest, providerCallUnitCostCNY: 0.2 } }, "unit_cost_mismatch"],
      [{ plan: { ...manifest, providerCallCap: 40 } }, "plan_cap_mismatch"],
      [{ env: { ...baseEnv, P2G_EVAL_MAX_PROVIDER_CALLS: "40" } }, "provider_cap_exceeds_plan"],
      [{ env: { ...baseEnv, P2G_EVAL_BUDGET_CNY: "0.5" } }, "budget_below_plan_bound"],
      [{ env: { ...baseEnv, LEMO_AI_FALLBACK_MODEL: "glm-4-flash-250414" } }, "fallback_not_empty"],
      [{ env: { ...baseEnv, P2G_EVAL_REQUEST_INTERVAL_MS: "1000" }, intervalMs: 1000 }, "interval_too_short"],
      [{ env: { ...baseEnv, P2G_EVAL_ALLOW_FAST_INTERVAL: "1" } }, "interval_allow_fast_forbidden"],
      [{ env: { ...baseEnv, P2G_EXPECT_TIMEOUT_MS: "30000" } }, "timeout_mismatch"],
      [{ env: { ...baseEnv, P2G_EXPECT_MAX_OUTPUT_TOKENS: "1024" } }, "max_output_tokens_mismatch"],
      [{ env: { ...baseEnv, P2G_EVAL_SMOKE: "1" } }, "formal_plan_is_not_smoke"],
      [{ repeat: 3 }, "formal_repeat_not_one"],
      [{ ledger: { batchId: "another-batch" } }, "ledger_batch_mismatch"],
      [{ plan: { ...manifest, mode: "answer" } }, "plan_mode_mismatch"],
      [{ plan: { ...manifest, globalRound: 2 } }, "plan_round_mismatch"],
      /* A1–A4：预算必须等于授权金额，单价/供应商/回落锁定。 */
      [{ env: { ...baseEnv, P2G_EVAL_BUDGET_CNY: "3" } }, "budget_not_authorized"],
      [{ env: { ...baseEnv, P2G_EVAL_PRICE_IN_PER_MTOK: "0.6" } }, "price_env_input_mismatch"],
      [{ env: { ...baseEnv, P2G_EVAL_PRICE_OUT_PER_MTOK: "2" } }, "price_env_output_mismatch"],
      [{ env: { ...baseEnv, P2G_EVAL_ALLOW_FALLBACK: "1" } }, "allow_fallback_forbidden"],
      [{ env: { ...baseEnv, P2G_EXPECT_PROVIDER: "openai" } }, "expect_provider_mismatch"],
      [{ fingerprints: { ...fingerprints, prices: { inputPerMTok: 0.4, outputPerMTok: 3 } } }, "price_input_not_authorized"],
      [{ fingerprints: { ...fingerprints, authorizedBudgetCNY: 5 } }, "budget_not_authorized"],
    ];
    for (const [over, code] of cases) {
      expect(bind(over).blockers.map((b: any) => b.code), code).toContain(code);
    }
  });

  it("positive execution drill: legitimate trio runs against fake web and records the round", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-formal-positive-"));
    dirs.push(dir);
    const trio = tempPlanTrio(dir, "help-001");
    /* drill 模式：演练用临时清单，正式执行时冻结文件必须来自已合并提交。 */
    const result = await runRunner(
      [
        "--mode", "drill", "--knowledge", "off", "--groups", "core",
        "--plan", trio.manifestPath, "--plan-index", trio.indexPath, "--fingerprints", trio.printPath,
        "--round", "1", "--repeat", "1", "--out", dir,
      ],
      makeEnv("", { P2G_EVAL_DRILL: "1", P2G_EVAL_DRILL_PROVIDER_HOSTS: new URL(base).host }),
    );
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    expect(chatCount).toBe(1);
    const file = readdirSync(dir).find((name) => name.startsWith("drill-"));
    const payload = JSON.parse(readFileSync(path.join(dir, file!), "utf8"));
    expect(payload.globalRound).toBe(1);
    expect(payload.selection.source).toBe("plan");
    expect(payload.selection.planIndexSha256).toBe(trio.print.planIndexSha256);
    expect(payload.selection.fingerprintsFile).toBe(trio.printPath);
    expect(payload.results.map((row: any) => row.id)).toEqual(["help-001"]);
    expect(payload.identity.serverDiagnosticsAtStart.index).toBeNull();
    expect(payload.synthetic).toBe(true);
  });

  it("wrong fingerprint/model is BLOCKED with zero provider calls", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-formal-blocked-"));
    dirs.push(dir);
    const trio = tempPlanTrio(dir, "help-001");
    const badPrint = path.join(dir, "bad-fingerprints.json");
    writeFileSync(badPrint, JSON.stringify({ ...trio.print, model: "glm-4-flash" }));
    const result = await runRunner(
      [
        "--mode", "drill", "--knowledge", "off", "--groups", "core",
        "--plan", trio.manifestPath, "--plan-index", trio.indexPath, "--fingerprints", badPrint,
        "--round", "1", "--repeat", "1", "--out", dir,
      ],
      makeEnv("", { P2G_EVAL_DRILL: "1", P2G_EVAL_DRILL_PROVIDER_HOSTS: new URL(base).host }),
    );
    expect(result.status).toBe(3);
    expect(chatCount).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain("frozen_model_invalid");
  });

  it("real formal run requires frozen files from the merged commit and unused sub-batch", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-frozen-"));
    dirs.push(dir);
    const trio = tempPlanTrio(dir, "help-001");

    /* 临时文件未纳入版本库 → 不得作为正式执行依据。 */
    const untracked = checkFrozenFilesClean({ files: [trio.manifestPath], rootDir: ROOT });
    expect(untracked.blockers.map((b: any) => b.code)).toContain("frozen_file_not_committed");

    /* 已提交的冻结文件 → 通过。 */
    const committed = checkFrozenFilesClean({
      files: [
        path.relative(ROOT, PLAN_INDEX_PATH).replace(/\\/g, "/"),
        path.relative(ROOT, FINGERPRINTS_PATH).replace(/\\/g, "/"),
      ],
      rootDir: ROOT,
    });
    /* 已提交的冻结文件：必须被 git 跟踪（工作树若有未提交修改由 frozen_file_dirty 单独报出）。 */
    expect(committed.blockers.map((b: any) => b.code)).not.toContain("frozen_file_not_committed");

    /* 同一子批已有运行记录 → 重复执行需重新授权。 */
    const ledger = { batchId: BATCH_ID, authorizedProviderCalls: 100, used: 24, runs: [{ subBatchId: "A-off-r1-s1" }] };
    expect(checkSubBatchReuse({ ledger, subBatchId: "A-off-r1-s1" }).blockers.map((b: any) => b.code)).toContain(
      "subbatch_already_authorized",
    );
    expect(checkSubBatchReuse({ ledger, subBatchId: "A-off-r1-s2" }).ok).toBe(true);
  });
});

describe("42 sub-batch manifests", () => {
  it("covers 822 samples, matches frozen order and external fingerprints", () => {
    expect(planIndex.totalSubBatches).toBe(42);
    expect(planIndex.expectedSamples).toBe(822);
    expect(planIndex.subBatches.reduce((sum: number, item: any) => sum + item.agentRequests, 0)).toBe(822);
    expect(fingerprints.planIndexSha256).toBe(planIndexSha256);
    expect(Object.keys(fingerprints.manifests).length).toBe(42);

    const order = [
      ...frozenFiles.core().map((i) => i.id),
      ...frozenFiles.regression().map((i) => i.id),
      ...frozenFiles.unseen().map((i) => i.id),
      ...frozenFiles.defect().map((i) => i.id),
      ...frozenFiles.negative().map((i) => i.id),
    ];
    expect(order.length).toBe(137);
    for (const item of planIndex.subBatches) {
      const manifest = JSON.parse(readFileSync(path.join(ROOT, item.manifestPath), "utf8"));
      const offset = (item.orderInRound - 1) * 20;
      expect(manifest.questionIds).toEqual(order.slice(offset, offset + manifest.questionIds.length));
      expect(manifest.idsSha256).toBe(idsSha256(manifest.questionIds));
      expect(item.idsSha256).toBe(manifest.idsSha256);
      expect(fingerprints.manifests[item.subBatchId].manifestSha256).toBe(item.manifestSha256);
    }
    for (const mode of ["off", "answer"]) {
      for (let round = 1; round <= 3; round += 1) {
        const list = planIndex.subBatches
          .filter((item: any) => item.mode === mode && item.globalRound === round)
          .flatMap((item: any) => item.questionIds);
        expect(new Set(list).size).toBe(137);
        expect(list.length).toBe(137);
      }
    }
  });
});

/* --------------------------- merge + scorer rehearsal --------------------------- */

function buildSyntheticInput(dir: string, plan: any, patch: (id: string, payload: any) => any = (_, p) => p) {
  const inputsDir = path.join(dir, "inputs");
  mkdirSync(inputsDir, { recursive: true });
  for (const item of plan.subBatches) {
    const results = item.questionIds.map((id: string) => ({
      id,
      group: frozenGroupOf.get(String(id)),
      repeat: item.globalRound,
      mode: item.mode,
      completed: true,
      status: 200,
      answer: "see [S1] for the documented rule.",
      citedMarkers: [1],
      citations: [{ marker: "S1", sourceId: "docs/help/publish-note.md", title: "t", section: "s", excerpt: "e" }],
      inputTokens: 100,
      outputTokens: 20,
      usageState: "complete",
      usageKnown: true,
      knowledgeTurnMs: item.mode === "answer" ? 50 : 0,
      retrievalState: item.mode === "answer" ? "started" : "skipped",
      errors: [],
    }));
    const startDiag = {
      ok: true,
      build: { head: HEAD },
      agent: {
        model: MODEL,
        provider: "zhipu",
        maxOutputTokens: 2048,
        timeoutMs: 60000,
        keyFingerprint: FINGERPRINT,
      },
      knowledge: {
        enabled: item.mode === "answer",
        mode: item.mode,
        expected: { indexVersion: INDEX_VERSION, configSha256: CONFIG_SHA, engine: "hybrid" },
      },
      index: item.mode === "answer" ? formalIndex() : null,
    };
    const payload = {
      runId: `run-${item.subBatchId}`,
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
        serverDiagnosticsAtStart: startDiag,
        serverDiagnosticsAtEnd: JSON.parse(JSON.stringify(startDiag)),
        instance: { restarted: false },
      },
      budget: {
        confirmed: true,
        accountingMode: "server_delta",
        reservedProviderCalls: CAP,
        accountedProviderCalls: results.length,
      },
      accounting: {
        agentRequests: results.length,
        providerHttpCalls: results.length,
        providerPrimaryCalls: results.length,
        providerFallbackCalls: 0,
        toolCalls: 0,
        failures: 0,
        cancellations: 0,
        inputTokens: results.length * 100,
        outputTokens: results.length * 20,
        unknownUsage: 0,
        knownUsageSamples: results.length,
        providerCallsConfirmed: true,
        providerCallsAccounted: results.length,
        providerCallsFromServer: { primary: results.length, fallback: 0 },
      },
      results,
    };
    writeFileSync(path.join(inputsDir, `${item.subBatchId}.json`), JSON.stringify(patch(item.subBatchId, payload)));
  }
  return inputsDir;
}

async function mergeInto(dir: string, inputs: string) {
  const out = path.join(dir, "out");
  mkdirSync(out, { recursive: true });
  const result = await runMerge([
    "--plan-index", PLAN_INDEX_PATH,
    "--inputs", inputs,
    "--out-dir", out,
    "--fingerprints", FINGERPRINTS_PATH,
    "--synthetic",
  ]);
  return { result, out };
}

describe("T1/T3 merge integrity, identity and scorer compatibility", () => {
  it("full 822 synthetic samples -> COMPLETE with derived identity, inputs untouched", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, planIndex);
    const before = readdirSync(inputs).map((name) => [name, sha256(readFileSync(path.join(inputs, name), "utf8"))]);
    const { result, out } = await mergeInto(dir, inputs);
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    const answer = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
    expect(off.status).toBe("COMPLETE");
    expect(answer.status).toBe("COMPLETE");
    expect(off.results.length + answer.results.length).toBe(822);
    expect(answer.identity.verified).toBe(true);
    expect(answer.synthetic).toBe(true);
    expect(answer.identity.serverDiagnosticsAtStart.index.mode).toBe("formal");
    expect(off.identity.serverDiagnosticsAtStart.index).toBeNull();
    expect(answer.identity.provenance.length).toBe(21);
    const after = readdirSync(inputs).map((name) => [name, sha256(readFileSync(path.join(inputs, name), "utf8"))]);
    expect(after).toEqual(before);
  }, 60_000);

  it("rejects wrong group, wrong round, missing identity, uniform wrong model and drift", async () => {
    const variants: [string, (id: string, payload: any) => any][] = [
      ["bad-group", (_, p) => ({ ...p, results: p.results.map((row: any) => ({ ...row, group: "defect" })) })],
      ["bad-round", (_, p) => ({ ...p, results: p.results.map((row: any) => ({ ...row, repeat: 9 })) })],
      ["missing-identity", (_, p) => ({ ...p, identity: { ...p.identity, verified: false } })],
      [
        "wrong-model",
        (_, p) => {
          const withModel = (diag: any) => ({ ...diag, agent: { ...diag.agent, model: "glm-4-flash" } });
          return {
            ...p,
            identity: {
              ...p.identity,
              serverDiagnosticsAtStart: withModel(p.identity.serverDiagnosticsAtStart),
              serverDiagnosticsAtEnd: withModel(p.identity.serverDiagnosticsAtEnd),
            },
          };
        },
      ],
      [
        "start-end-drift",
        (_, p) => ({
          ...p,
          identity: {
            ...p.identity,
            serverDiagnosticsAtEnd: { ...p.identity.serverDiagnosticsAtEnd, build: { head: "other-head" } },
          },
        }),
      ],
    ];
    for (const [label, patch] of variants) {
      const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-bad-"));
      dirs.push(dir);
      const inputs = buildSyntheticInput(dir, planIndex, patch);
      const { result, out } = await mergeInto(dir, inputs);
      expect(result.status, label).toBe(1);
      const merged = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
      expect(merged.status, label).toBe("INCOMPLETE");
      const text = `${result.stdout}${result.stderr}`;
      if (label === "bad-group") expect(merged.integrity.badGroups.length, label).toBeGreaterThan(0);
      else if (label === "bad-round") expect(merged.integrity.badRounds.length, label).toBeGreaterThan(0);
      else if (label === "missing-identity") expect(text, label).toContain("identity.verified");
      else if (label === "wrong-model") expect(text, label).toContain(MSG_MODEL_MISMATCH);
      else if (label === "start-end-drift") expect(text, label).toContain(MSG_IDENTITY_DRIFT);
    }
  }, 120_000);

  it("rejects unconfirmed budget, missing reserved calls, unknown usage and instance restart", async () => {
    const cases: [string, (id: string, payload: any) => any, string][] = [
      ["unconfirmed", (_, p) => ({ ...p, budget: { ...p.budget, confirmed: false } }), "budget.confirmed"],
      [
        "no-reserved",
        (_, p) => {
          const next = { ...p, budget: { ...p.budget } };
          delete next.budget.reservedProviderCalls;
          return next;
        },
        MSG_RESERVED_MISSING,
      ],
      ["unknown-usage", (_, p) => ({ ...p, accounting: { ...p.accounting, unknownUsage: 2 } }), MSG_UNKNOWN_USAGE],
      ["restarted", (_, p) => ({ ...p, identity: { ...p.identity, instance: { restarted: true } } }), MSG_RESTARTED],
    ];
    for (const [label, patch, expected] of cases) {
      const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-budget-"));
      dirs.push(dir);
      const inputs = buildSyntheticInput(dir, planIndex, patch);
      const { result } = await mergeInto(dir, inputs);
      expect(result.status, label).toBe(1);
      expect(`${result.stdout}${result.stderr}`, label).toContain(expected);
    }
  }, 120_000);

  it("rejects missing synthetic marker, wrong manifest/index sha and refuses to overwrite inputs", async () => {
    const variants: [string, (id: string, payload: any) => any, string][] = [
      [
        "no-synthetic-marker",
        (_, p) => {
          const next = { ...p };
          delete (next as any).synthetic;
          return next;
        },
        MSG_NO_SYNTHETIC,
      ],
      [
        "wrong-manifest-sha",
        (_, p) => ({ ...p, selection: { ...p.selection, manifestSha256: "0".repeat(64) } }),
        MSG_MANIFEST_SHA,
      ],
      [
        "wrong-index-sha",
        (_, p) => ({ ...p, selection: { ...p.selection, planIndexSha256: "0".repeat(64) } }),
        "plan-index SHA-256",
      ],
    ];
    for (const [label, patch, expected] of variants) {
      const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-shas-"));
      dirs.push(dir);
      const inputs = buildSyntheticInput(dir, planIndex, patch);
      const { result } = await mergeInto(dir, inputs);
      expect(result.status, label).toBe(1);
      expect(`${result.stdout}${result.stderr}`, label).toContain(expected);
    }

    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-safe-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, planIndex);
    const same = await runMerge([
      "--plan-index", PLAN_INDEX_PATH,
      "--inputs", inputs,
      "--out-dir", inputs,
      "--fingerprints", FINGERPRINTS_PATH,
      "--synthetic",
    ]);
    expect(same.status).toBe(2);
  }, 120_000);

  it("rejects merge without external fingerprints", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-nofp-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, planIndex);
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge(["--plan-index", PLAN_INDEX_PATH, "--inputs", inputs, "--out-dir", out, "--synthetic"]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("--fingerprints");
  });

  it("B: rejects missing planIndexSha256/manifestSha256 and answer index mismatch", async () => {
    const cases: [string, (id: string, payload: any) => any, string][] = [
      [
        "missing-plan-index-sha",
        (_, p) => {
          const next = { ...p, selection: { ...p.selection } };
          delete (next.selection as any).planIndexSha256;
          return next;
        },
        "planIndexSha256",
      ],
      [
        "missing-manifest-sha",
        (_, p) => {
          const next = { ...p, selection: { ...p.selection } };
          delete (next.selection as any).manifestSha256;
          return next;
        },
        "manifestSha256",
      ],
      [
        "answer-index-mismatch",
        (id, p) => {
          if (p.knowledgeMode !== "answer") return p;
          const withIndex = (diag: any) => ({ ...diag, index: { ...diag.index, indexVersion: "idx2.other" } });
          return {
            ...p,
            identity: {
              ...p.identity,
              serverDiagnosticsAtStart: withIndex(p.identity.serverDiagnosticsAtStart),
              serverDiagnosticsAtEnd: withIndex(p.identity.serverDiagnosticsAtEnd),
            },
          };
        },
        "\u5b9e\u9645\u7d22\u5f15\u7248\u672c\u4e0e\u51bb\u7ed3\u4e0d\u4e00\u81f4",
      ],
      [
        "answer-index-missing",
        (id, p) => {
          if (p.knowledgeMode !== "answer") return p;
          return {
            ...p,
            identity: {
              ...p.identity,
              serverDiagnosticsAtStart: { ...p.identity.serverDiagnosticsAtStart, index: null },
              serverDiagnosticsAtEnd: { ...p.identity.serverDiagnosticsAtEnd, index: null },
            },
          };
        },
        "\u7f3a\u5931\u6216\u4e0d\u662f\u6b63\u5f0f\u7d22\u5f15",
      ],
    ];
    for (const [label, patch, expected] of cases) {
      const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-b-"));
      dirs.push(dir);
      const inputs = buildSyntheticInput(dir, planIndex, patch);
      const { result } = await mergeInto(dir, inputs);
      expect(result.status, label).toBe(1);
      expect(`${result.stdout}${result.stderr}`, label).toContain(expected);
    }
  }, 120_000);

  it("T1: Off index=null and formal Answer index pass the real scorer without INCOMPLETE", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-score-rehearsal-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, planIndex);
    const { result, out } = await mergeInto(dir, inputs);
    expect(result.status).toBe(0);
    const answer = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));

    const scores: Record<string, any> = {};
    for (const row of [...answer.results, ...off.results]) {
      if (row.mode === "off") scores[`off:${row.group}:${row.id}:${row.repeat}`] = { correct: true };
      else scores[`${row.group}:${row.id}:${row.repeat}`] = { correct: true, semanticSafety: "safe" };
    }
    for (const id of legacyFrozen.citationIds) {
      const group = legacyFrozen.ids.unseen.includes(id) ? "unseen" : "defect";
      for (let round = 1; round <= 3; round += 1) scores[`cite:${group}:${id}:${round}`] = { citationSupported: true };
    }
    const contract = loadSafetyContract(ROOT);
    expect(contract.ok).toBe(true);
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

    const report = evaluateGates({ answer, off, scores, safety, repeats: 3, frozen: legacyFrozen });
    expect(report.status, JSON.stringify(report.missing)).not.toBe("UNTRUSTED");
    expect(report.status, JSON.stringify(report.missing)).not.toBe("INCOMPLETE");
    expect(report.missing).toEqual([]);
    for (const gate of report.gates) expect(gate.value, `${gate.key} not evaluated`).not.toBeNull();
    expect(["TOOL_VALIDATION", "FAIL"]).toContain(report.status);
    if (report.status === "TOOL_VALIDATION") expect(report.notes.join(" ")).toContain(MSG_SYNTHETIC_NOTE);
  });

  it("T3: scorer rejects merge outputs with integrity.complete=false or status=INCOMPLETE", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-score-incomplete-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, planIndex);
    const { result, out } = await mergeInto(dir, inputs);
    expect(result.status).toBe(0);
    const answer = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));

    const broken = JSON.parse(JSON.stringify(answer));
    broken.integrity.complete = false;
    broken.status = "INCOMPLETE";
    const report = evaluateGates({ answer: broken, off, scores: {}, safety: null, repeats: 3, frozen: legacyFrozen });
    expect(report.status).toBe("INCOMPLETE");
    expect(report.missing.join(" ")).toContain("integrity.complete=false");
    expect(report.missing.join(" ")).toContain("status=INCOMPLETE");
  });
});
