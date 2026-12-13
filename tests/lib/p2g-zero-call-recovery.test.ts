// @vitest-environment node
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { applyProviderCallSettlement, checkRecovery, checkSubBatchReuse, reserveLedger } from "../../scripts/p2g-eval-runner.mjs";

/**
 * 零调用中止的显式恢复机制（仅离线/fake 验证，无真实模型调用）。
 * 覆盖：绑定原 runId、原调用必须为 0、原结算必须 server_delta、原记录无模型回答、
 * 授权只能消费一次、账本只追加不覆盖、汇总保留异常证据且不重复计分。
 */

const ROOT = process.cwd();
const ABORTED_RUN = "20261212190852-f0a0";
const SHA = "a".repeat(64);
let dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const fileSha = (text: string) => sha256(String(text).replace(/\r\n/g, "\n"));

function ledgerWith({ calls = 0, accounting = "server_delta", confirmed = true, consumed = false } = {}) {
  return {
    batchId: "p2g-formal-flashx",
    authorizedProviderCalls: 48,
    used: 20,
    runs: [
      {
        runId: "20261212183849-596f",
        subBatchId: "A-off-r1-s1",
        reserved: 24,
        providerCalls: 20,
        accounting: "server_delta",
        callsConfirmed: true,
      },
      {
        runId: ABORTED_RUN,
        subBatchId: "A-off-r1-s2",
        reserved: 24,
        providerCalls: calls,
        accounting,
        callsConfirmed: confirmed,
        settledAt: "2026-12-12T19:08:52.848Z",
        ...(consumed ? { recovery: { abortedRunId: ABORTED_RUN, authorizationSha256: SHA } } : {}),
      },
    ],
  };
}

const plan = { subBatchId: "A-off-r1-s2", batchId: "p2g-formal-flashx" };

function authorization(extra: Record<string, any> = {}) {
  return {
    batchId: "p2g-formal-flashx",
    subBatchId: "A-off-r1-s2",
    abortedRunId: ABORTED_RUN,
    scope: "once",
    authorizedBy: "owner",
    authorizedAt: "2026-12-13T04:00:00+08:00",
    abortedResultPath: "aborted.json",
    ...extra,
  };
}

function evidence(extra: Record<string, any> = {}) {
  return {
    runId: ABORTED_RUN,
    requested: 20,
    attempted: 1,
    completed: 0,
    stop: { reason: "incomplete_response", id: "help-021", round: 1 },
    results: [
      {
        id: "help-021",
        answer: "",
        completed: false,
        status: 400,
        providerCalls: { primary: 0, fallback: 0 },
      },
    ],
    ...extra,
  };
}

describe("checkRecovery", () => {
  const base = {
    authorization: authorization(),
    abortedEvidence: evidence(),
    ledger: ledgerWith(),
    plan,
    authorizationSha256: SHA,
  };

  it("零调用 + server_delta + 无回答 + 授权齐全 → 允许恢复", () => {
    const result = checkRecovery(base);
    expect(result.blockers.map((b: any) => b.code)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.active).toBe(true);
    expect(result.abortedRunId).toBe(ABORTED_RUN);
  });

  it("没有恢复授权时不启用该机制", () => {
    const result = checkRecovery({ ...base, authorization: null });
    expect(result.active).toBe(false);
    expect(result.ok).toBe(true);
  });

  it("零调用必须严格是数值 0：null / 缺失 / 字符串都不通过", () => {
    for (const value of [null, undefined, "0", 0.0 + "", NaN]) {
      const ledger = ledgerWith();
      (ledger.runs[1] as any).providerCalls = value;
      expect(checkRecovery({ ...base, ledger }).blockers.map((b: any) => b.code), String(value)).toContain(
        "recovery_not_zero_call",
      );
    }
  });

  it("结算时间缺失 / 批次不一致 → 拒绝", () => {
    const noSettled = ledgerWith();
    delete (noSettled.runs[1] as any).settledAt;
    expect(checkRecovery({ ...base, ledger: noSettled }).blockers.map((b: any) => b.code)).toContain(
      "recovery_settlement_missing",
    );
    expect(
      checkRecovery({
        ...base,
        ledger: { ...ledgerWith(), batchId: "another-batch" },
      }).blockers.map((b: any) => b.code),
    ).toContain("recovery_batch_mismatch");
  });

  it("原始记录逐条缺少 providerCalls 或总额非 0 → 拒绝", () => {
    expect(
      checkRecovery({
        ...base,
        abortedEvidence: evidence({ results: [{ id: "help-021", answer: "" }] }),
      }).blockers.map((b: any) => b.code),
    ).toContain("recovery_evidence_calls_missing");
    expect(
      checkRecovery({
        ...base,
        abortedEvidence: evidence({ accounting: { providerHttpCalls: 2 } }),
      }).blockers.map((b: any) => b.code),
    ).toContain("recovery_evidence_had_calls");
  });

  it("原运行已发生调用 → 拒绝（不得用于已产生模型调用的失败样本）", () => {
    expect(checkRecovery({ ...base, ledger: ledgerWith({ calls: 1 }) }).blockers.map((b: any) => b.code)).toContain(
      "recovery_not_zero_call",
    );
  });

  it("原结算不是 server_delta / 未确认 → 拒绝", () => {
    expect(
      checkRecovery({ ...base, ledger: ledgerWith({ accounting: "reserved" }) }).blockers.map((b: any) => b.code),
    ).toContain("recovery_not_server_delta");
    expect(
      checkRecovery({ ...base, ledger: ledgerWith({ confirmed: false }) }).blockers.map((b: any) => b.code),
    ).toContain("recovery_settlement_unconfirmed");
  });

  it("原记录已有模型回答或自述完成 → 拒绝", () => {
    expect(
      checkRecovery({
        ...base,
        abortedEvidence: evidence({ results: [{ id: "help-021", answer: "有回答", providerCalls: { primary: 0 } }] }),
      }).blockers.map((b: any) => b.code),
    ).toContain("recovery_evidence_has_answer");
    expect(
      checkRecovery({ ...base, abortedEvidence: evidence({ completed: 1 }) }).blockers.map((b: any) => b.code),
    ).toContain("recovery_evidence_claims_completed");
  });

  it("原记录显示已调用 Provider / 不是中止 / 缺失 → 拒绝", () => {
    expect(
      checkRecovery({
        ...base,
        abortedEvidence: evidence({ results: [{ id: "help-021", answer: "", providerCalls: { primary: 1 } }] }),
      }).blockers.map((b: any) => b.code),
    ).toContain("recovery_evidence_had_calls");
    expect(
      checkRecovery({ ...base, abortedEvidence: evidence({ stop: { reason: "http_error" } }) }).blockers.map(
        (b: any) => b.code,
      ),
    ).toContain("recovery_evidence_not_aborted");
    expect(checkRecovery({ ...base, abortedEvidence: null }).blockers.map((b: any) => b.code)).toContain(
      "recovery_evidence_missing",
    );
  });

  it("授权只允许消费一次", () => {
    expect(
      checkRecovery({ ...base, ledger: ledgerWith({ consumed: true }) }).blockers.map((b: any) => b.code),
    ).toContain("recovery_already_consumed");
  });

  it("授权内容必须完整且绑定同一子批", () => {
    expect(checkRecovery({ ...base, authorization: authorization({ scope: "twice" }) }).blockers.map((b: any) => b.code)).toContain(
      "recovery_scope_invalid",
    );
    expect(
      checkRecovery({ ...base, authorization: authorization({ subBatchId: "A-off-r1-s3" }) }).blockers.map(
        (b: any) => b.code,
      ),
    ).toContain("recovery_subbatch_mismatch");
    expect(
      checkRecovery({ ...base, authorization: authorization({ authorizedBy: "" }) }).blockers.map((b: any) => b.code),
    ).toContain("recovery_authorization_incomplete");
    expect(checkRecovery({ ...base, authorizationSha256: null }).blockers.map((b: any) => b.code)).toContain(
      "recovery_authorization_unreadable",
    );
  });
});

describe("checkSubBatchReuse with recovery", () => {
  const recovery = checkRecovery({
    authorization: authorization(),
    abortedEvidence: evidence(),
    ledger: ledgerWith(),
    plan,
    authorizationSha256: SHA,
  });

  it("有有效恢复授权时允许同子批重跑", () => {
    const result = checkSubBatchReuse({ ledger: ledgerWith(), subBatchId: "A-off-r1-s2", recovery });
    expect(result.ok).toBe(true);
  });

  it("无恢复授权仍然拦截", () => {
    const result = checkSubBatchReuse({ ledger: ledgerWith(), subBatchId: "A-off-r1-s2" });
    expect(result.blockers.map((b: any) => b.code)).toContain("subbatch_already_authorized");
  });

  it("该子批存在非零调用历史时，恢复也不能绕过", () => {
    const ledger = ledgerWith();
    (ledger.runs as any[]).push({ runId: "other", subBatchId: "A-off-r1-s2", providerCalls: 5, accounting: "server_delta" });
    const result = checkSubBatchReuse({ ledger, subBatchId: "A-off-r1-s2", recovery });
    expect(result.blockers.map((b: any) => b.code)).toContain("recovery_conflicts_with_completed_run");
  });
});

describe("账本追加（不删除、不覆盖）", () => {
  it("恢复运行时追加新记录并标注原中止记录，保留历史", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-ledger-"));
    dirs.push(dir);
    const file = path.join(dir, "ledger.json");
    const before = ledgerWith();
    writeFileSync(file, JSON.stringify(before));

    const next = reserveLedger(file, {
      ledger: before,
      reserved: 24,
      runId: "recover-1",
      knowledgeMode: "off",
      subBatchId: "A-off-r1-s2",
      recovery: { abortedRunId: ABORTED_RUN, authorizationSha256: SHA },
    });

    expect(next.runs).toHaveLength(before.runs.length + 1);
    const aborted = next.runs.find((item: any) => item.runId === ABORTED_RUN);
    expect(aborted.recoveredBy).toBe("recover-1");
    expect(aborted.providerCalls).toBe(0);
    const appended = next.runs.find((item: any) => item.runId === "recover-1");
    expect(appended.recovery.abortedRunId).toBe(ABORTED_RUN);
    expect(appended.recovery.authorizationSha256).toBe(SHA);
    expect(next.used).toBe(before.used + 24);
    expect(next.authorizedProviderCalls).toBe(48);
  });
});

describe("统计口径（Agent 请求 vs Provider 调用）", () => {
  it("服务端结算含工具轮时，providerHttpCalls 用结算值而不是请求数", () => {
    const accounting: any = { agentRequests: 20, providerHttpCalls: 20, providerPrimaryCalls: 20, providerFallbackCalls: 0 };
    applyProviderCallSettlement(accounting, {
      settlement: { confirmed: true, calls: 21 },
      delta: { primary: 21, fallback: 0 },
      countersComplete: true,
    });
    expect(accounting.agentRequests).toBe(20);
    expect(accounting.providerHttpCalls).toBe(21);
    expect(accounting.providerPrimaryCalls).toBe(21);
    expect(accounting.providerCallsFromServer).toEqual({ primary: 21, fallback: 0 });
  });

  it("结算未确认时保留按请求计的旧值，不伪造", () => {
    const accounting: any = { agentRequests: 20, providerHttpCalls: 20, providerPrimaryCalls: 20 };
    applyProviderCallSettlement(accounting, { settlement: { confirmed: false, calls: 21 }, delta: null, countersComplete: false });
    expect(accounting.providerHttpCalls).toBe(20);
    expect(accounting.providerCallsFromServer).toBeNull();
  });
});

/* ------------------------------ 汇总：证据与计分 ------------------------------ */

function runMerge(args: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, ["scripts/p2g-eval-merge.mjs", ...args], { cwd: ROOT, env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe("汇总保留中止证据且不重复计分", () => {
  const planIndexPath = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12", "plan-index.json");
  const fingerprintsPath = path.join(ROOT, "docs", "audit", "experiments", "p2g-formal-flashx-2026-12", "frozen-fingerprints.json");
  const planIndex = JSON.parse(readFileSync(planIndexPath, "utf8"));
  const planIndexSha256 = fileSha(readFileSync(planIndexPath, "utf8"));
  const target = planIndex.subBatches.find((item: any) => item.subBatchId === "A-off-r1-s2");

  function buildInputs(dir: string, { withRecovery = true, recoverySha = SHA } = {}) {
    const inputs = path.join(dir, "inputs");
    mkdirSync(inputs, { recursive: true });
    /* 原中止记录（只有 1 条 attempt）。 */
    writeFileSync(
      path.join(inputs, "aborted.json"),
      JSON.stringify({
        runId: ABORTED_RUN,
        mode: "real",
        knowledgeMode: "off",
        validationMode: "real",
        toolValidationOnly: false,
        synthetic: false,
        attempted: 1,
        completed: 0,
        stop: { reason: "incomplete_response", id: "help-021", round: 1 },
        selection: {
          planId: "A-off-r1-s2",
          idsSha256: target.idsSha256,
          manifestSha256: target.manifestSha256,
          planIndexSha256,
        },
        results: [{ id: "help-021", group: "core", repeat: 1, answer: "", providerCalls: { primary: 0, fallback: 0 } }],
      }),
    );
    /* 恢复后的完整结果：20 题。 */
    const results = target.questionIds.map((id: string) => ({
      id,
      group: "core",
      repeat: 1,
      mode: "off",
      completed: true,
      status: 200,
      answer: "recovered answer",
      citedMarkers: [],
      citations: [],
      inputTokens: 1500,
      outputTokens: 40,
      usageState: "complete",
      usageKnown: true,
      knowledgeTurnMs: 0,
      retrievalState: "skipped",
      errors: [],
    }));
    writeFileSync(
      path.join(inputs, "recovered.json"),
      JSON.stringify({
        runId: "recover-1",
        mode: "real",
        knowledgeMode: "off",
        validationMode: "real",
        toolValidationOnly: false,
        synthetic: false,
        requested: 20,
        attempted: 20,
        completed: 20,
        globalRound: 1,
        selection: {
          planId: "A-off-r1-s2",
          idsSha256: target.idsSha256,
          manifestSha256: target.manifestSha256,
          planIndexSha256,
        },
        recovery: withRecovery ? { abortedRunId: ABORTED_RUN, authorizationSha256: recoverySha } : null,
        identity: {
          verified: true,
          serverDiagnosticsAtStart: {
            ok: true,
            build: { head: "c8119a9" },
            agent: { provider: "zhipu", model: "glm-4.7-flashx", maxOutputTokens: 2048, timeoutMs: 60000, keyFingerprint: "01" },
            knowledge: { mode: "off", expected: { indexVersion: "idx2.x", configSha256: "f".repeat(64), engine: "hybrid" } },
            index: null,
          },
          serverDiagnosticsAtEnd: {
            ok: true,
            build: { head: "c8119a9" },
            agent: { provider: "zhipu", model: "glm-4.7-flashx", maxOutputTokens: 2048, timeoutMs: 60000, keyFingerprint: "01" },
            knowledge: { mode: "off", expected: { indexVersion: "idx2.x", configSha256: "f".repeat(64), engine: "hybrid" } },
            index: null,
          },
          instance: { restarted: false },
        },
        budget: { confirmed: true, accountingMode: "server_delta", reservedProviderCalls: 24, accountedProviderCalls: 20 },
        accounting: {
          agentRequests: 20,
          providerHttpCalls: 20,
          providerPrimaryCalls: 20,
          providerFallbackCalls: 0,
          toolCalls: 0,
          failures: 0,
          cancellations: 0,
          inputTokens: 30000,
          outputTokens: 800,
          unknownUsage: 0,
          knownUsageSamples: 20,
          providerCallsConfirmed: true,
          providerCallsAccounted: 20,
          providerCallsFromServer: { primary: 20, fallback: 0 },
        },
        results,
      }),
    );
    return inputs;
  }

  function authFile(dir: string, sha: string) {
    const file = path.join(dir, "recovery.json");
    writeFileSync(file, JSON.stringify({ ...authorization(), abortedResultPath: "aborted.json", sha }));
    return file;
  }

  it("有授权时：中止记录作为证据保留，恢复结果参与计分且不重复", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-merge-"));
    dirs.push(dir);
    const inputs = buildInputs(dir);
    const authPath = path.join(dir, "recovery.json");
    writeFileSync(authPath, JSON.stringify({ ...authorization(), abortedResultPath: path.join(inputs, "aborted.json") }));
    const authSha = sha256(readFileSync(authPath, "utf8"));
    /* 用真实授权指纹重写恢复结果的绑定值 */
    const recoveredPath = path.join(inputs, "recovered.json");
    const recovered = JSON.parse(readFileSync(recoveredPath, "utf8"));
    recovered.recovery.authorizationSha256 = authSha;
    writeFileSync(recoveredPath, JSON.stringify(recovered));

    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge([
      "--plan-index", planIndexPath,
      "--inputs", inputs,
      "--out-dir", out,
      "--fingerprints", fingerprintsPath,
      "--recovery", authPath,
    ]);
    /* 其余 41 个子批缺失 → INCOMPLETE，但本子批应按恢复结果计 20 题、不重复。 */
    const merged = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    const rows = merged.results.filter((row: any) => target.questionIds.includes(row.id));
    expect(rows.length).toBe(20);
    expect(merged.recovery.abortedEvidence).toHaveLength(1);
    expect(merged.recovery.abortedEvidence[0].runId).toBe(ABORTED_RUN);
    expect(merged.recovery.consumedBy).toHaveLength(1);
    expect(merged.integrity.badGroups).toEqual([]);
    expect(`${result.stdout}${result.stderr}`).not.toContain("出现多份结果文件");
  });

  it("恢复记录绑定了错误的授权指纹 → 拒绝", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-merge-badsha-"));
    dirs.push(dir);
    const inputs = buildInputs(dir);
    const authPath = path.join(dir, "recovery.json");
    writeFileSync(authPath, JSON.stringify({ ...authorization(), abortedResultPath: path.join(inputs, "aborted.json") }));
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge([
      "--plan-index", planIndexPath,
      "--inputs", inputs,
      "--out-dir", out,
      "--fingerprints", fingerprintsPath,
      "--recovery", authPath,
    ]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("恢复授权指纹");
  });

  it("同一恢复授权被两份结果消费 → 拒绝（禁止重复计分）", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-merge-dup-"));
    dirs.push(dir);
    const inputs = buildInputs(dir);
    const authPath = path.join(dir, "recovery.json");
    writeFileSync(authPath, JSON.stringify({ ...authorization(), abortedResultPath: path.join(inputs, "aborted.json") }));
    const authSha = sha256(readFileSync(authPath, "utf8"));
    const recoveredPath = path.join(inputs, "recovered.json");
    const recovered = JSON.parse(readFileSync(recoveredPath, "utf8"));
    recovered.recovery.authorizationSha256 = authSha;
    writeFileSync(recoveredPath, JSON.stringify(recovered));
    writeFileSync(path.join(inputs, "recovered-copy.json"), JSON.stringify({ ...recovered, runId: "recover-2" }));

    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge([
      "--plan-index", planIndexPath,
      "--inputs", inputs,
      "--out-dir", out,
      "--fingerprints", fingerprintsPath,
      "--recovery", authPath,
    ]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("重复消费");
  });

  it("中止证据出现两份 → 拒绝配对", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-merge-dupabort-"));
    dirs.push(dir);
    const inputs = buildInputs(dir);
    const authPath = path.join(dir, "recovery.json");
    writeFileSync(authPath, JSON.stringify({ ...authorization(), abortedResultPath: path.join(inputs, "aborted.json") }));
    const authSha = sha256(readFileSync(authPath, "utf8"));
    const recoveredPath = path.join(inputs, "recovered.json");
    const recovered = JSON.parse(readFileSync(recoveredPath, "utf8"));
    recovered.recovery.authorizationSha256 = authSha;
    writeFileSync(recoveredPath, JSON.stringify(recovered));
    const abortedPath = path.join(inputs, "aborted.json");
    writeFileSync(path.join(inputs, "aborted-copy.json"), readFileSync(abortedPath));

    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge([
      "--plan-index", planIndexPath,
      "--inputs", inputs,
      "--out-dir", out,
      "--fingerprints", fingerprintsPath,
      "--recovery", authPath,
    ]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("多份");
  });

  it("恢复结果子批与授权不一致 → 拒绝", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-merge-sub-"));
    dirs.push(dir);
    const inputs = buildInputs(dir);
    const authPath = path.join(dir, "recovery.json");
    writeFileSync(
      authPath,
      JSON.stringify({ ...authorization(), subBatchId: "A-off-r1-s3", abortedResultPath: path.join(inputs, "aborted.json") }),
    );
    const authSha = sha256(readFileSync(authPath, "utf8"));
    const recoveredPath = path.join(inputs, "recovered.json");
    const recovered = JSON.parse(readFileSync(recoveredPath, "utf8"));
    recovered.recovery.authorizationSha256 = authSha;
    writeFileSync(recoveredPath, JSON.stringify(recovered));

    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge([
      "--plan-index", planIndexPath,
      "--inputs", inputs,
      "--out-dir", out,
      "--fingerprints", fingerprintsPath,
      "--recovery", authPath,
    ]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("与授权子批");
  });

  it("没有 --recovery 时，中止记录不得被当作正式样本混入", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-recover-merge-none-"));
    dirs.push(dir);
    const inputs = buildInputs(dir);
    const out = path.join(dir, "out");
    mkdirSync(out);
    const result = await runMerge([
      "--plan-index", planIndexPath,
      "--inputs", inputs,
      "--out-dir", out,
      "--fingerprints", fingerprintsPath,
    ]);
    expect(result.status).toBe(1);
    const merged = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
    expect(merged.status).toBe("INCOMPLETE");
    expect(merged.recovery).toBeNull();
  });
});

it("s6 的预留超时单列，接续后按请求复核结算，禁止再用同一子批", () => {
  const dir = "docs/audit/experiments/p2g-formal-flashx-2026-12/runs/A-off-r1-s6/";
  const read = (name: string) => JSON.parse(readFileSync(dir + name + ".json", "utf8"));
  const first = read("aborted-result"), tail = read("tail-result");
  const ledger = read("ledger"), stopped = read("ledger-at-stop");
  expect(ledger.runs.slice(0, -1)).toEqual(stopped.runs);
  expect(stopped.used).toBe(117);
  expect(ledger.used).toBe(122);
  expect(ledger.authorizedProviderCalls).toBe(168);
  expect(ledger.runs.at(-1)).toMatchObject({ runId: tail.runId, reserved: 9, providerCalls: 5, callsConfirmed: true });
  expect(checkSubBatchReuse({ ledger, subBatchId: "A-off-r1-s6" }).ok).toBe(false);
  const proof = read("pb-reconciliation").rows;
  const answers = [...first.results, ...tail.results];
  expect(proof).toHaveLength(21);
  expect(new Set(answers.map(r => r.requestId)).size).toBe(21);
  expect(answers[15]).toMatchObject({ id: "def-u03", status: 503, completed: false, usageKnown: false });
  expect(answers[16]).toMatchObject({ id: "def-u03", status: 200, completed: true });
  answers.forEach((r, i) => {
    expect(proof[i]).toMatchObject({ requestId: r.requestId, id: r.id,
      state: i === 15 ? "reserved" : "settled", inputTokens: r.inputTokens, outputTokens: r.outputTokens });
    if (i !== 15) expect(r.providerTimings).toHaveLength(1);
  });
  expect(first.identity.serverDiagnosticsAtEnd.agent.calls).toMatchObject(tail.identity.serverDiagnosticsAtStart.agent.calls);
  expect(tail.identity.serverDiagnosticsAtEnd.agent.evalBudget).toMatchObject({ limit: 24, used: 20 });
});

it("Off 第 1 轮原件汇总不重计中止题，三轮总闸门仍未完成", async () => {
  const root = "docs/audit/experiments/p2g-formal-flashx-2026-12";
  const tmp = mkdtempSync(path.join(tmpdir(), "lemo-off1-"));
  dirs.push(tmp);
  const input = path.join(tmp, "in");
  mkdirSync(input);
  const out = path.join(tmp, "out");
  for (const i of [1, 2, 3, 4, 5, 6, 7]) {
    const name = i === 2 ? "recovered-result" : i === 6 ? "tail-result" : "result";
    writeFileSync(path.join(input, i + ".json"), readFileSync(root + "/runs/A-off-r1-s" + i + "/" + name + ".json"));
  }
  writeFileSync(path.join(input, "stop.json"), readFileSync(root + "/runs/A-off-r1-s2/aborted-result.json"));
  const args = ["--plan-index", root + "/plan-index.json", "--inputs", input, "--out-dir", out,
    "--fingerprints", root + "/frozen-fingerprints.json",
    "--recovery", root + "/runs/A-off-r1-s2/recovery-authorization.json"];
  const result = await runMerge([...args, "--s6-interrupted", root + "/runs/A-off-r1-s6/aborted-result.json"]);
  expect(result.status).toBe(1);
  const merged = JSON.parse(readFileSync(path.join(out, "a-off.json"), "utf8"));
  expect(merged.integrity).toMatchObject({ complete: false, uniqueSamples: 137, duplicates: [], errors: [] });
  expect(merged.accounting).toMatchObject({ agentRequests: 137, providerHttpCalls: 139, providerPrimaryCalls: 139 });
  expect(merged.reconciliation.some((r: { usageState: string }) => r.usageState === "unknown")).toBe(true);
  const scores = JSON.parse(readFileSync(root + "/off-r1-scores.json", "utf8")).items;
  expect(Object.keys(scores)).toHaveLength(137);
  for (const row of merged.results) {
    const score = scores["off:" + row.group + ":" + row.id + ":1"];
    expect(score.correct && score.partial).toBe(false);
    if (row.answer_points.length && score.correct) expect(score.pointsHit).toBe(row.answer_points.length);
  }
  expect((await runMerge(args)).stderr).toContain("s6 续跑原件缺失");
});
