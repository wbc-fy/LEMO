// @vitest-environment node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { checkRound, idsSha256, loadGroups, selectRows } from "../../scripts/p2g-eval-runner.mjs";

/**
 * Formal eval shard tools (fake web only; no real model calls).
 *
 * Covers: mid-list id selection, global rounds 2/3, unknown/duplicate ids,
 * illegal round, 42 sub-batch manifests covering all 822 samples, merge
 * duplicate/missing/drift/non-real rejection, read-only merge, cumulative budget.
 */

const ROOT = process.cwd();
const HEAD = "abc1234";
const FINGERPRINT = "0123456789ab";
const INSTANCE_START = "2026-12-11T00:00:00.000Z";
const PLAN_DIR = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12");

let server: Server | null = null;
let base = "";
let chatCount = 0;
let instanceStart = INSTANCE_START;
let dirs: string[] = [];
const ORIGINAL = { ...process.env };

const ids = (file: string) =>
  readFileSync(path.join(ROOT, "tests", "knowledge", "eval", file), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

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
    if (url.pathname === "/api/collections/users/auth-with-password") {
      json(res, 200, { token: "fake-user-token" });
      return;
    }
    if (url.pathname === "/api/agent/diagnostics") {
      json(res, 200, diagnostics());
      return;
    }
    if (url.pathname === "/api/collections/agent_usage_requests/records") {
      json(res, 200, {
        items: [{ state: "settled", settleStatus: "done", inputTokens: 100, outputTokens: 20, knowledgeMetrics: null }],
      });
      return;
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
  instanceStart = INSTANCE_START;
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
    P2G_EVAL_REQUEST_INTERVAL_MS: "0",
    P2G_EVAL_ALLOW_FAST_INTERVAL: "1",
    P2G_EVAL_PRICE_IN_PER_MTOK: "0.5",
    P2G_EVAL_PRICE_OUT_PER_MTOK: "3",
    P2G_EVAL_BUDGET_CNY: "0.5",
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

function runRunner(
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = 60_000,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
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

function tempLedger(dir: string, authorized = 100): string {
  const file = path.join(dir, "ledger.json");
  writeFileSync(file, JSON.stringify({ batchId: "shard-test", authorizedProviderCalls: authorized, used: 0, runs: [] }));
  return file;
}

describe("shard selection and round guard", () => {
  const coreIds = ids("questions.jsonl")
    .filter((item) => item.enabled === true)
    .map((item) => item.id);
  const rows = coreIds.map((id) => ({ id, group: "core", question: id }));

  it("selects a mid-list subset in the manifest order", () => {
    const picked = coreIds.slice(21, 25);
    const result = selectRows({ rows, ids: picked, round: 1, mode: "off" });
    expect(result.ok).toBe(true);
    expect(result.rows.map((row: any) => row.id)).toEqual(picked);
    expect(result.rows[0].id).not.toBe(coreIds[0]);
  });

  it("rejects unknown ids, duplicate ids and ids+limit conflict", () => {
    expect(selectRows({ rows, ids: ["no-such-id"] }).blockers.map((b: any) => b.code)).toContain("ids_unknown");
    expect(selectRows({ rows, ids: [coreIds[0], coreIds[0]] }).blockers.map((b: any) => b.code)).toContain(
      "ids_duplicate",
    );
    expect(selectRows({ rows, ids: [coreIds[0]], limit: 5 }).blockers.map((b: any) => b.code)).toContain(
      "ids_limit_conflict",
    );
  });

  it("rejects fingerprint mismatch and illegal rounds", () => {
    const picked = coreIds.slice(0, 3);
    const plan = { subBatchId: "x", mode: "off", globalRound: 1, questionIds: picked, idsSha256: "deadbeef" };
    expect(selectRows({ rows, ids: [], plan, round: 1, mode: "off" }).blockers.map((b: any) => b.code)).toContain(
      "plan_fingerprint_mismatch",
    );
    expect(checkRound({ round: 4, repeat: 1 }).blockers.map((b: any) => b.code)).toContain("round_invalid");
    expect(checkRound({ round: 2, repeat: 2 }).blockers.map((b: any) => b.code)).toContain("round_repeat_conflict");
    expect(checkRound({ round: 3, repeat: 1 }).ok).toBe(true);
  });
});

describe("42 sub-batch manifests", () => {
  const plan = JSON.parse(readFileSync(path.join(PLAN_DIR, "plan-index.json"), "utf8"));

  it("covers all 822 samples with no gap or overlap per mode/round", () => {
    expect(plan.totalSubBatches).toBe(42);
    expect(plan.expectedSamples).toBe(822);
    const total = plan.subBatches.reduce((sum: number, item: any) => sum + item.agentRequests, 0);
    expect(total).toBe(822);
    for (const mode of ["off", "answer"]) {
      for (let round = 1; round <= 3; round += 1) {
        const list = plan.subBatches
          .filter((item: any) => item.mode === mode && item.globalRound === round)
          .flatMap((item: any) => item.questionIds);
        expect(new Set(list).size).toBe(137);
        expect(list.length).toBe(137);
      }
    }
    expect(plan.totalProviderCallCap).toBe(42 * 24);
  });

  it("each manifest fingerprint matches its frozen id list", () => {
    for (const item of plan.subBatches) {
      const manifest = JSON.parse(readFileSync(path.join(ROOT, item.manifestPath), "utf8"));
      const expected = createHash("sha256").update(`${manifest.questionIds.join("\n")}\n`, "utf8").digest("hex");
      expect(manifest.idsSha256).toBe(expected);
      expect(item.idsSha256).toBe(expected);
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
        "scripts/p2g-eval-runner.mjs",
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
      makeEnv(ledger),
    );
    expect(result.status).toBe(0);
    const file = readdirSync(dir).find((name) => name.startsWith("a-off-"));
    const payload = JSON.parse(readFileSync(path.join(dir, file!), "utf8"));
    expect(payload.globalRound).toBe(2);
    expect(payload.selection.source).toBe("ids");
    expect(payload.selection.idsSha256).toBe(idsSha256(picked));
    expect(payload.results.map((row: any) => row.id)).toEqual(picked);
    expect(payload.results.every((row: any) => row.repeat === 2)).toBe(true);
  });

  it("cumulative budget: second sub-batch is blocked when its cap exceeds the ledger remainder", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-shard-budget-"));
    dirs.push(dir);
    const ledger = tempLedger(dir, 30);
    const rows = loadGroups({ groups: ["core"] }).rows;
    const first = rows.slice(0, 2).map((row) => row.id);
    const run1 = await runRunner(
      [
        "scripts/p2g-eval-runner.mjs",
        "--mode",
        "real",
        "--knowledge",
        "off",
        "--groups",
        "core",
        "--ids",
        first.join(","),
        "--repeat",
        "1",
        "--out",
        dir,
      ],
      makeEnv(ledger),
    );
    expect(run1.status).toBe(0);
    expect(JSON.parse(readFileSync(ledger, "utf8")).used).toBe(2);

    const run2 = await runRunner(
      [
        "scripts/p2g-eval-runner.mjs",
        "--mode",
        "real",
        "--knowledge",
        "off",
        "--groups",
        "core",
        "--ids",
        rows
          .slice(2, 4)
          .map((row) => row.id)
          .join(","),
        "--repeat",
        "1",
        "--out",
        dir,
      ],
      makeEnv(ledger, { P2G_EVAL_MAX_PROVIDER_CALLS: "40" }),
    );
    expect(run2.status).toBe(3);
    expect(`${run2.stdout}${run2.stderr}`).toContain("cap_exceeds_ledger_remaining");
    expect(JSON.parse(readFileSync(ledger, "utf8")).used).toBe(2);
  });
});

/* --------------------------- merge (synthetic inputs) --------------------------- */

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function makeInputs(dir: string, plan: any, { skip = "", duplicate = "", drift = false } = {}) {
  const inputsDir = path.join(dir, "inputs");
  mkdirSync(inputsDir, { recursive: true });
  for (const item of plan.subBatches) {
    if (item.subBatchId === skip) continue;
    const results = item.questionIds.map((id: string, index: number) => ({
      id,
      group: index % 2 === 0 ? "core" : "regression",
      repeat: item.globalRound,
      mode: item.mode,
      completed: true,
      status: 200,
      answer: "ok",
      inputTokens: 100,
      outputTokens: 20,
      usageState: "complete",
      usageKnown: true,
      errors: [],
    }));
    if (item.subBatchId === duplicate) results.push({ ...results[0] });
    const file = path.join(inputsDir, `${item.subBatchId}.json`);
    writeFileSync(
      file,
      JSON.stringify({
        runId: `run-${item.subBatchId}`,
        mode: "real",
        knowledgeMode: item.mode,
        repeat: 1,
        globalRound: item.globalRound,
        selection: { planId: item.subBatchId, idsSha256: item.idsSha256 },
        smoke: false,
        validationMode: "real",
        toolValidationOnly: false,
        identity: {
          serverDiagnosticsAtStart: {
            build: { head: drift && item.subBatchId.endsWith("s2") ? "other-head" : "abc1234" },
            agent: {
              model: "glm-4.7-flashx",
              provider: "zhipu",
              maxOutputTokens: 2048,
              timeoutMs: 60000,
              keyFingerprint: "0123456789ab",
            },
            knowledge: {
              expected: { indexVersion: "idx2.test", configSha256: "f".repeat(64), engine: "hybrid" },
            },
            index: null,
          },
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
        },
        results,
      }),
    );
  }
  return inputsDir;
}

function runMerge(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["scripts/p2g-eval-merge.mjs", ...args], { cwd: ROOT, env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe("merge (read-only)", () => {
  const plan = JSON.parse(readFileSync(path.join(PLAN_DIR, "plan-index.json"), "utf8"));
  const planPath = path.join(PLAN_DIR, "plan-index.json");

  it("42 complete inputs -> COMPLETE 822 and inputs untouched", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-"));
    dirs.push(dir);
    const inputs = makeInputs(dir, plan);
    const before = readdirSync(inputs).map((name) => {
      const full = path.join(inputs, name);
      return [name, statSync(full).mtimeMs, sha256(readFileSync(full, "utf8"))];
    });
    const out = path.join(dir, "out");
    mkdirSync(out, { recursive: true });
    const result = await runMerge(["--index", planPath, "--inputs", inputs, "--out-dir", out]);
    expect(result.status).toBe(0);
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    const answer = JSON.parse(readFileSync(path.join(out, "b-answer.json"), "utf8"));
    expect(off.integrity.complete).toBe(true);
    expect(answer.integrity.complete).toBe(true);
    expect(off.results.length + answer.results.length).toBe(822);
    expect(off.status).toBe("COMPLETE");
    const after = readdirSync(inputs).map((name) => {
      const full = path.join(inputs, name);
      return [name, statSync(full).mtimeMs, sha256(readFileSync(full, "utf8"))];
    });
    expect(after).toEqual(before);
  });

  it("missing sub-batch -> INCOMPLETE with missing samples listed", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-miss-"));
    dirs.push(dir);
    const inputs = makeInputs(dir, plan, { skip: "A-off-r1-s1" });
    const out = path.join(dir, "out");
    mkdirSync(out, { recursive: true });
    const result = await runMerge(["--index", planPath, "--inputs", inputs, "--out-dir", out]);
    expect(result.status).toBe(1);
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    expect(off.status).toBe("INCOMPLETE");
    expect(off.integrity.missingSubBatches).toBe(1);
    expect(off.integrity.missing.length).toBe(20);
  });

  it("duplicate sample -> INCOMPLETE", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-dup-"));
    dirs.push(dir);
    const inputs = makeInputs(dir, plan, { duplicate: "A-off-r1-s1" });
    const out = path.join(dir, "out");
    mkdirSync(out, { recursive: true });
    const result = await runMerge(["--index", planPath, "--inputs", inputs, "--out-dir", out]);
    expect(result.status).toBe(1);
    const off = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    expect(off.integrity.duplicates.length).toBe(1);
    expect(off.status).toBe("INCOMPLETE");
  });

  it("identity drift -> rejected", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-drift-"));
    dirs.push(dir);
    const inputs = makeInputs(dir, plan, { drift: true });
    const out = path.join(dir, "out");
    mkdirSync(out, { recursive: true });
    const result = await runMerge(["--index", planPath, "--inputs", inputs, "--out-dir", out]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("\u8eab\u4efd\u6f02\u79fb");
  });

  it("drill/smoke or unknown planId results are rejected", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-merge-fake-"));
    dirs.push(dir);
    const inputs = makeInputs(dir, plan);
    writeFileSync(
      path.join(inputs, "drill-extra.json"),
      JSON.stringify({ selection: { planId: null }, validationMode: "drill", results: [] }),
    );
    const out = path.join(dir, "out");
    mkdirSync(out, { recursive: true });
    const result = await runMerge(["--index", planPath, "--inputs", inputs, "--out-dir", out]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("\u62d2\u7edd\u6df7\u5165");
  });
});
