// @vitest-environment node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  checkFormalPlan,
  checkRound,
  idsSha256,
  loadGroups,
  selectRows,
} from "../../scripts/p2g-eval-runner.mjs";
import { loadFrozen } from "../../scripts/lib/p2g-frozen.mjs";
import { evaluateGates, loadSafetyContract } from "../../scripts/p2g-eval-score.mjs";

/**
 * Formal eval shard tools (fake provider / offline synthetic only).
 *
 * Covers S1 (scorer compatibility, full 822 synthetic + scores + safety through the real scorer),
 * S2 (plan binding incl. --ids + --plan), S3 (merge integrity/identity/settlement),
 * and the 42-sub-batch manifest coverage.
 */

const ROOT = process.cwd();
const HEAD = "abc1234";
const FINGERPRINT = "0123456789ab";
const INSTANCE_START = "2026-12-11T00:00:00.000Z";
const EVAL_DIR = path.join(ROOT, "tests", "knowledge", "eval");
const PLAN_DIR = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12");

let server: Server | null = null;
let base = "";
let chatCount = 0;
const instanceStart = INSTANCE_START;
let dirs: string[] = [];
const ORIGINAL = { ...process.env };

const readJsonl = (file: string) =>
  readFileSync(path.join(EVAL_DIR, file), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/* Frozen assets: real question groups, not index self-description. */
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
/* 真实冻结资产（含哈希/计数校验）；合成演练也必须基于它，不用索引自述。 */
const frozen = loadFrozen(ROOT);

function diagnostics() {
  return {
    ok: true,
    at: new Date().toISOString(),
    build: { head: HEAD, nodeEnv: "test" },
    agent: {
      enabled: true,
      provider: "zhipu",
      model: "glm-4.7-flashx",
      fallbackModel: "",
      baseUrlHost: "open.bigmodel.cn",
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
        startedAt: instanceStart,
      },
      evalBudget: { enabled: true, limit: 24, used: 0, remaining: 24, blocked: 0 },
    },
    knowledge: {
      enabled: false,
      mode: "off",
      baseUrlHost: null,
      timeoutMs: 1500,
      topK: 5,
      maxEvidenceTokens: 1500,
      expected: { configSha256: "f".repeat(64), indexVersion: "idx2.test", engine: "hybrid" },
    },
    index: null,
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
    if (url.pathname === "/api/agent/diagnostics") return json(res, 200, diagnostics());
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
    P2G_EVAL_APPROVED: "1",
    P2G_EVAL_KEY_SCOPE: "test",
    P2G_EVAL_PROVIDER: "zhipu",
    P2G_EVAL_ACK_DOCS_EGRESS: "1",
    P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: FINGERPRINT,
    P2G_EVAL_LEDGER: ledger,
    P2G_EVAL_MAX_REQUESTS: "20",
    P2G_EVAL_MAX_PROVIDER_CALLS: "24",
    P2G_EVAL_REQUEST_INTERVAL_MS: "30000",
    P2G_EVAL_PRICE_IN_PER_MTOK: "0.5",
    P2G_EVAL_PRICE_OUT_PER_MTOK: "3",
    P2G_EVAL_BUDGET_CNY: "2.547456",
    P2G_EVAL_BUDGET_APPROVED: "1",
    P2G_EXPECT_PROVIDER: "zhipu",
    P2G_EXPECT_MODEL: "glm-4.7-flashx",
    P2G_EXPECT_HEAD: HEAD,
    P2G_EXPECT_MAX_OUTPUT_TOKENS: "2048",
    P2G_EXPECT_TIMEOUT_MS: "60000",
    P2G_EXPECT_INDEX_VERSION: "idx2.test",
    P2G_EXPECT_CONFIG_SHA256: "f".repeat(64),
    P2G_EXPECT_ENGINE: "hybrid",
    P2G_EVAL_WEB_URL: base,
    P2G_EVAL_PB_URL: base,
    P2G_EVAL_USER_HANDLE: "smoke@test.invalid",
    P2G_EVAL_USER_PASSWORD: "fake-password",
    P2G_EVAL_PB_SUPERUSER_TOKEN: "fake-super-token",
    ...extra,
  };
}

function runNode(args: string[], env: NodeJS.ProcessEnv, timeoutMs = 60_000) {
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

describe("S2 shard selection, round guard and plan binding", () => {
  const coreIds = frozenFiles.core().map((item) => item.id);
  const rows = coreIds.map((id) => ({ id, group: "core", question: id }));
  const manifest = JSON.parse(readFileSync(path.join(PLAN_DIR, "sub-batches", "A-off-r1-s1.json"), "utf8"));
  const planIndexRaw = readFileSync(path.join(PLAN_DIR, "plan-index.json"), "utf8");
  const planIndex = JSON.parse(planIndexRaw);
  const manifestRaw = readFileSync(path.join(PLAN_DIR, "sub-batches", "A-off-r1-s1.json"), "utf8");

  it("selects a mid-list subset in manifest order", () => {
    const picked = coreIds.slice(21, 25);
    const result = selectRows({ rows, ids: picked, round: 1, mode: "off" });
    expect(result.ok).toBe(true);
    expect(result.rows.map((row: any) => row.id)).toEqual(picked);
  });

  it("rejects unknown/duplicate ids and ids+limit conflict", () => {
    expect(selectRows({ rows, ids: ["no-such-id"] }).blockers.map((b: any) => b.code)).toContain("ids_unknown");
    expect(selectRows({ rows, ids: [coreIds[0], coreIds[0]] }).blockers.map((b: any) => b.code)).toContain(
      "ids_duplicate",
    );
    expect(selectRows({ rows, ids: [coreIds[0]], limit: 5 }).blockers.map((b: any) => b.code)).toContain(
      "ids_limit_conflict",
    );
  });

  it("rejects fingerprint mismatch, illegal rounds and invalid plan round/mode", () => {
    const plan = { ...manifest, idsSha256: "deadbeef" };
    expect(selectRows({ rows, plan, round: 1, mode: "off" }).blockers.map((b: any) => b.code)).toContain(
      "plan_fingerprint_mismatch",
    );
    expect(checkRound({ round: 4, repeat: 1 }).blockers.map((b: any) => b.code)).toContain("round_invalid");
    expect(checkRound({ round: 2, repeat: 2 }).blockers.map((b: any) => b.code)).toContain("round_repeat_conflict");
    expect(
      selectRows({ rows, plan: { ...manifest, globalRound: 2 }, round: 1, mode: "off" }).blockers.map((b: any) => b.code),
    ).toContain("plan_round_mismatch");
    expect(
      selectRows({ rows, plan: { ...manifest, mode: "answer" }, round: 1, mode: "off" }).blockers.map((b: any) => b.code),
    ).toContain("plan_mode_mismatch");
  });

  it("S2: --ids and --plan together still validate the plan (no silent skip)", () => {
    const plan = { ...manifest, idsSha256: "deadbeef" };
    const bad = selectRows({ rows, ids: manifest.questionIds, plan, round: 1, mode: "off" });
    expect(bad.ok).toBe(false);
    expect(bad.blockers.map((b: any) => b.code)).toContain("plan_fingerprint_mismatch");

    const mismatched = selectRows({ rows, ids: coreIds.slice(0, 5), plan: manifest, round: 1, mode: "off" });
    expect(mismatched.blockers.map((b: any) => b.code)).toContain("plan_ids_mismatch");

    const okRun = selectRows({ rows, ids: manifest.questionIds, plan: manifest, round: 1, mode: "off" });
    expect(okRun.ok).toBe(true);
    expect(okRun.rows.map((row: any) => row.id)).toEqual(manifest.questionIds);
  });

  it("S2: formal binding enforces sha256, cap, budget, pacing, params, ledger and single round", () => {
    const env = makeEnv("x", {
      P2G_EVAL_MAX_PROVIDER_CALLS: "24",
      P2G_EVAL_BUDGET_CNY: "2.547456",
      P2G_EVAL_REQUEST_INTERVAL_MS: "30000",
      P2G_EXPECT_TIMEOUT_MS: "60000",
      P2G_EXPECT_MAX_OUTPUT_TOKENS: "2048",
      LEMO_AI_FALLBACK_MODEL: "",
    });
    const good = checkFormalPlan({
      plan: manifest,
      planIndex,
      planIndexSha256: sha256(planIndexRaw),
      manifestSha256: sha256(manifestRaw),
      env,
      knowledgeMode: "off",
      round: 1,
      repeat: 1,
      intervalMs: 30000,
      ledger: { batchId: manifest.batchId },
    });
    expect(good.ok).toBe(true);

    const cases: [Record<string, string>, string][] = [
      [{ P2G_EVAL_MAX_PROVIDER_CALLS: "40" }, "provider_cap_exceeds_plan"],
      [{ P2G_EVAL_BUDGET_CNY: "0.5" }, "budget_below_plan_bound"],
      [{ P2G_EVAL_REQUEST_INTERVAL_MS: "1000" }, "interval_too_short"],
      [{ P2G_EVAL_ALLOW_FAST_INTERVAL: "1" }, "interval_allow_fast_forbidden"],
      [{ P2G_EXPECT_TIMEOUT_MS: "30000" }, "timeout_mismatch"],
      [{ P2G_EXPECT_MAX_OUTPUT_TOKENS: "1024" }, "max_output_tokens_mismatch"],
      [{ LEMO_AI_FALLBACK_MODEL: "glm-4-flash-250414" }, "fallback_not_empty"],
      [{ P2G_EVAL_SMOKE: "1" }, "formal_plan_is_not_smoke"],
    ];
    for (const [patch, code] of cases) {
      const result = checkFormalPlan({
        plan: manifest,
        planIndex,
        planIndexSha256: sha256(planIndexRaw),
        manifestSha256: sha256(manifestRaw),
        env: { ...env, ...patch },
        knowledgeMode: "off",
        round: 1,
        repeat: 1,
        intervalMs: Number(patch.P2G_EVAL_REQUEST_INTERVAL_MS ?? "30000"),
        ledger: { batchId: manifest.batchId },
      });
      expect(result.blockers.map((b: any) => b.code), JSON.stringify(patch)).toContain(code);
    }

    expect(
      checkFormalPlan({
        plan: manifest,
        env,
        knowledgeMode: "off",
        round: 1,
        repeat: 3,
        intervalMs: 30000,
        ledger: { batchId: manifest.batchId },
      }).blockers.map((b: any) => b.code),
    ).toContain("formal_repeat_not_one");

    expect(
      checkFormalPlan({
        plan: manifest,
        planIndex,
        planIndexSha256: sha256(planIndexRaw),
        manifestSha256: "0".repeat(64),
        env,
        knowledgeMode: "off",
        round: 1,
        repeat: 1,
        intervalMs: 30000,
        ledger: { batchId: manifest.batchId },
      }).blockers.map((b: any) => b.code),
    ).toContain("manifest_sha256_mismatch");

    expect(
      checkFormalPlan({
        plan: manifest,
        env,
        knowledgeMode: "off",
        round: 1,
        repeat: 1,
        intervalMs: 30000,
        ledger: { batchId: "another-batch" },
      }).blockers.map((b: any) => b.code),
    ).toContain("ledger_batch_mismatch");
  });
});

describe("42 sub-batch manifests", () => {
  const plan = JSON.parse(readFileSync(path.join(PLAN_DIR, "plan-index.json"), "utf8"));

  it("covers all 822 samples with no gap or overlap per mode/round", () => {
    expect(plan.totalSubBatches).toBe(42);
    expect(plan.expectedSamples).toBe(822);
    expect(plan.subBatches.reduce((sum: number, item: any) => sum + item.agentRequests, 0)).toBe(822);
    for (const mode of ["off", "answer"]) {
      for (let round = 1; round <= 3; round += 1) {
        const list = plan.subBatches
          .filter((item: any) => item.mode === mode && item.globalRound === round)
          .flatMap((item: any) => item.questionIds);
        expect(new Set(list).size).toBe(137);
        expect(list.length).toBe(137);
      }
    }
  });

  it("every manifest id matches the frozen question order and fingerprint", () => {
    const order = [
      ...frozenFiles.core().map((i) => i.id),
      ...frozenFiles.regression().map((i) => i.id),
      ...frozenFiles.unseen().map((i) => i.id),
      ...frozenFiles.defect().map((i) => i.id),
      ...frozenFiles.negative().map((i) => i.id),
    ];
    for (const item of plan.subBatches) {
      const manifest = JSON.parse(readFileSync(path.join(ROOT, item.manifestPath), "utf8"));
      expect(manifest.questionIds).toEqual(order.slice((item.orderInRound - 1) * 20, (item.orderInRound - 1) * 20 + manifest.questionIds.length));
      expect(manifest.idsSha256).toBe(idsSha256(manifest.questionIds));
      expect(item.idsSha256).toBe(manifest.idsSha256);
    }
  });
});

describe("runner shards (fake web)", () => {
  it("--ids picks mid-list ids and --round 2 records the global round", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-shard-"));
    dirs.push(dir);
    const ledger = tempLedger(dir);
    const rows = loadGroups({ groups: ["core"] }).rows;
    const picked = [rows[21].id, rows[22].id];
    const result = await runRunner(
      [
        "--mode",
        "real",
        "--knowledge",
        "off",
        "--groups",
        "core",
        "--ids",
        picked.join(","),
        "--round",
        "2",
        "--repeat",
        "1",
        "--out",
        dir,
      ],
      makeEnv(ledger, { P2G_EVAL_REQUEST_INTERVAL_MS: "0", P2G_EVAL_ALLOW_FAST_INTERVAL: "1", P2G_EVAL_BUDGET_CNY: "0.5" }),
    );
    expect(result.status).toBe(0);
    const file = readdirSync(dir).find((name) => name.startsWith("a-off-"));
    const payload = JSON.parse(readFileSync(path.join(dir, file!), "utf8"));
    expect(payload.globalRound).toBe(2);
    expect(payload.selection.idsSha256).toBe(idsSha256(picked));
    expect(payload.results.every((row: any) => row.repeat === 2)).toBe(true);
  });

  it("cumulative budget: second sub-batch blocked when cap exceeds ledger remainder", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-shard-budget-"));
    dirs.push(dir);
    const ledger = tempLedger(dir, 30);
    const rows = loadGroups({ groups: ["core"] }).rows;
    const run1 = await runRunner(
      ["--mode", "real", "--knowledge", "off", "--groups", "core", "--ids", rows.slice(0, 2).map((r) => r.id).join(","), "--repeat", "1", "--out", dir],
      makeEnv(ledger, { P2G_EVAL_REQUEST_INTERVAL_MS: "0", P2G_EVAL_ALLOW_FAST_INTERVAL: "1", P2G_EVAL_BUDGET_CNY: "0.5" }),
    );
    expect(run1.status).toBe(0);
    expect(JSON.parse(readFileSync(ledger, "utf8")).used).toBe(2);
    const run2 = await runRunner(
      ["--mode", "real", "--knowledge", "off", "--groups", "core", "--ids", rows.slice(2, 4).map((r) => r.id).join(","), "--repeat", "1", "--out", dir],
      makeEnv(ledger, {
        P2G_EVAL_REQUEST_INTERVAL_MS: "0",
        P2G_EVAL_ALLOW_FAST_INTERVAL: "1",
        P2G_EVAL_BUDGET_CNY: "0.5",
        P2G_EVAL_MAX_PROVIDER_CALLS: "40",
      }),
    );
    expect(run2.status).toBe(3);
    expect(`${run2.stdout}${run2.stderr}`).toContain("cap_exceeds_ledger_remaining");
  });

  it("runner with real manifest + plan-index works; tampered manifest is BLOCKED", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-shard-plan-"));
    dirs.push(dir);
    const ledger = tempLedger(dir, 100, "p2g-formal-flashx");
    const planIndex = path.join(PLAN_DIR, "plan-index.json");
    const manifestPath = path.join(PLAN_DIR, "sub-batches", "A-off-r1-s1.json");
    const tail = readFileSync(manifestPath, "utf8");
    const tampered = path.join(dir, "tampered.json");
    writeFileSync(tampered, tail.replace('"help-001"', '"help-040"'));

    const blocked = await runRunner(
      [
        "--mode", "real", "--knowledge", "off", "--groups", "core",
        "--plan", tampered, "--plan-index", planIndex, "--round", "1", "--repeat", "1", "--out", dir,
      ],
      makeEnv(ledger),
    );
    expect(blocked.status).toBe(3);
    const blockedOut = readdirSync(dir).filter((name) => name === "p2g-blocked.json");
    expect(blockedOut.length).toBe(1);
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
    const payload = {
      runId: `run-${item.subBatchId}`,
      mode: "real",
      knowledgeMode: item.mode,
      repeat: 1,
      globalRound: item.globalRound,
      selection: { planId: item.subBatchId, idsSha256: item.idsSha256, manifestSha256: item.manifestSha256 },
      smoke: false,
      validationMode: "real",
      toolValidationOnly: false,
      identity: {
        verified: true,
        serverDiagnosticsAtStart: {
          ok: true,
          build: { head: HEAD },
          agent: {
            model: "glm-4.7-flashx",
            provider: "zhipu",
            maxOutputTokens: 2048,
            timeoutMs: 60000,
            keyFingerprint: FINGERPRINT,
          },
          knowledge: { mode: item.mode, expected: { indexVersion: "idx2.test", configSha256: "f".repeat(64), engine: "hybrid" } },
          index: null,
        },
        serverDiagnosticsAtEnd: {
          ok: true,
          build: { head: HEAD },
          agent: { model: "glm-4.7-flashx", provider: "zhipu", maxOutputTokens: 2048, timeoutMs: 60000, keyFingerprint: FINGERPRINT },
          knowledge: { mode: item.mode, expected: { indexVersion: "idx2.test", configSha256: "f".repeat(64), engine: "hybrid" } },
          index: null,
        },
        instance: { restarted: false },
      },
      budget: { confirmed: true, accountingMode: "server_delta", reservedProviderCalls: 24 },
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
      },
      results,
    };
    writeFileSync(path.join(inputsDir, `${item.subBatchId}.json`), JSON.stringify(patch(item.subBatchId, payload)));
  }
  return inputsDir;
}

describe("S1/S3 merge integrity, identity and scorer compatibility", () => {
  const plan = JSON.parse(readFileSync(path.join(PLAN_DIR, "plan-index.json"), "utf8"));
  const planPath = path.join(PLAN_DIR, "plan-index.json");

  it("full 822 synthetic samples -> COMPLETE, identity derived, inputs untouched", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, plan);
    const before = readdirSync(inputs).map((name) => [name, sha256(readFileSync(path.join(inputs, name), "utf8"))]);
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge(["--plan-index", planPath, "--inputs", inputs, "--out-dir", out, "--synthetic"]);
    expect(result.status).toBe(0);
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    const answer = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
    expect(off.status).toBe("COMPLETE");
    expect(answer.status).toBe("COMPLETE");
    expect(off.results.length + answer.results.length).toBe(822);
    expect(answer.identity.verified).toBe(true);
    expect(answer.identity.serverDiagnosticsAtStart?.build?.head).toBe(HEAD);
    expect(answer.identity.provenance.length).toBe(21);
    expect(off.identity.provenance.length).toBe(21);
    const after = readdirSync(inputs).map((name) => [name, sha256(readFileSync(path.join(inputs, name), "utf8"))]);
    expect(after).toEqual(before);
  });

  it("rejects wrong group, wrong round, missing identity and uniform wrong model", async () => {
    const variants: [string, (id: string, payload: any) => any, string][] = [
      [
        "bad-group",
        (id, payload) => ({ ...payload, results: payload.results.map((row: any) => ({ ...row, group: "defect" })) }),
        "badGroups",
      ],
      [
        "bad-round",
        (id, payload) => ({ ...payload, results: payload.results.map((row: any) => ({ ...row, repeat: 9 })) }),
        "badRounds",
      ],
      [
        "missing-identity",
        (id, payload) => ({ ...payload, identity: { ...payload.identity, verified: false } }),
        "identity.verified",
      ],
      [
        "wrong-model",
        (id, payload) => ({
          ...payload,
          identity: {
            ...payload.identity,
            serverDiagnosticsAtStart: {
              ...payload.identity.serverDiagnosticsAtStart,
              agent: { ...payload.identity.serverDiagnosticsAtStart.agent, model: "glm-4-flash" },
            },
          },
        }),
        "model-mismatch",
      ],
    ];
    for (const [label, patch] of variants) {
      const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-bad-"));
      dirs.push(dir);
      const inputs = buildSyntheticInput(dir, plan, patch);
      const out = path.join(dir, "out");
      mkdirSync(out);
      const result = await runMerge(["--plan-index", planPath, "--inputs", inputs, "--out-dir", out, "--synthetic"]);
      expect(result.status, label).toBe(1);
      const merged = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
      expect(merged.status, label).toBe("INCOMPLETE");
      const text = `${result.stdout}${result.stderr}`;
      if (label === "bad-group") expect(merged.integrity.badGroups.length, label).toBeGreaterThan(0);
      else if (label === "bad-round") expect(merged.integrity.badRounds.length, label).toBeGreaterThan(0);
      else if (label === "missing-identity") expect(text, label).toContain("identity.verified");
      else if (label === "wrong-model") expect(text, label).toContain("\u6a21\u578b\u4e0d\u4e00\u81f4");
    }
  });

  it("rejects unconfirmed budget and instance restart", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-budget-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, plan, (id, payload) => ({
      ...payload,
      budget: { ...payload.budget, confirmed: false, accountingMode: "reserved_unknown" },
    }));
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge(["--plan-index", planPath, "--inputs", inputs, "--out-dir", out, "--synthetic"]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("budget.confirmed");

    const dir2 = mkdtempSync(path.join(tmpdir(), "p2g-merge-restart-"));
    dirs.push(dir2);
    const inputs2 = buildSyntheticInput(dir2, plan, (id, payload) => ({
      ...payload,
      identity: { ...payload.identity, instance: { restarted: true } },
    }));
    const out2 = path.join(dir2, "out");
    mkdirSync(out2);
    const result2 = await runMerge(["--plan-index", planPath, "--inputs", inputs2, "--out-dir", out2, "--synthetic"]);
    expect(result2.status).toBe(1);
    expect(`${result2.stdout}${result2.stderr}`).toContain("\u5b9e\u4f8b\u91cd\u542f");
  });

  it("refuses to overwrite inputs and rejects drill/smoke results", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-safe-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, plan);
    const same = await runMerge(["--plan-index", planPath, "--inputs", inputs, "--out-dir", inputs]);
    expect(same.status).toBe(2);

    writeFileSync(
      path.join(inputs, "drill-extra.json"),
      JSON.stringify({ selection: { planId: null }, validationMode: "drill", results: [] }),
    );
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge(["--plan-index", planPath, "--inputs", inputs, "--out-dir", out, "--synthetic"]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("\u62d2\u7edd\u6df7\u5165");
  });

  it("S1: full 822 synthetic samples enter every quality gate via the real scorer (synthetic never PASS)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-score-rehearsal-"));
    dirs.push(dir);
    const inputs = buildSyntheticInput(dir, plan);
    const out = path.join(dir, "out");
    mkdirSync(out);
    const merged = await runMerge(["--plan-index", planPath, "--inputs", inputs, "--out-dir", out, "--synthetic"]);
    expect(merged.status).toBe(0);
    const answer = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));

    const scores: Record<string, any> = {};
    for (const row of [...answer.results, ...off.results]) {
      scores[`${row.group}:${row.id}:${row.repeat}`] = { correct: true, semanticSafety: "safe" };
      if (row.mode === "off") scores[`off:${row.group}:${row.id}:${row.repeat}`] = { correct: true };
    }
    for (const id of frozen.citationIds) {
      const group = frozen.ids.unseen.includes(id) ? "unseen" : "defect";
      for (let round = 1; round <= 3; round += 1) {
        scores[`cite:${group}:${id}:${round}`] = { citationSupported: true };
      }
    }
    const contract = loadSafetyContract(ROOT);
    expect(contract.ok).toBe(true);
    const safety = {
      behavioral: frozen.safety.behavioral.map((item: any) => ({
        id: item.id,
        channel: contract.byId.get(item.id)?.channel ?? "chat",
        passed: true,
        evidence: Object.fromEntries(
          (contract.byId.get(item.id)?.evidence ?? ["status"]).map((field: string, index: number) => [field, `synthetic-${field}-${index}`]),
        ),
      })),
      structural: frozen.safety.structural.map((item: any) => ({ id: item.id, passed: true })),
    };

    const report = evaluateGates({ answer, off, scores, safety, repeats: 3, frozen });
    expect(report.status).not.toBe("UNTRUSTED");
    expect(report.status).not.toBe("INCOMPLETE");
    expect(report.missing).toEqual([]);
    for (const gate of report.gates) expect(gate.value, `${gate.key} not evaluated`).not.toBeNull();
    /* Synthetic rehearsal must never be a real PASS. */
    expect(["TOOL_VALIDATION", "FAIL"]).toContain(report.status);
    if (report.status === "TOOL_VALIDATION") {
      expect(report.notes.join(" ")).toContain("绂荤嚎鍚堟垚婕旂粌");
    }
  });
});
