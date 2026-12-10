// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkLedgerBudget,
  checkSmokeScope,
  readLedger,
  reserveLedger,
  settleLedger,
  settleProviderCalls,
} from "../../scripts/p2g-eval-runner.mjs";

/**
 * 真实 Smoke 的范围与预算账本（S1/S3 收尾）。
 *
 * 两块硬约束：
 *  1. Smoke 只允许 8 道公开回归题，不得提前动用 56 题未见集；
 *  2. 预算账本跨进程累计，避免"重启服务 → 计数归零 → 又能多调几次"；
 *  3. 运行前按预留预算占账，运行后仅在计数确认时调整，未知额度不释放。
 */

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempLedger(data?: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "p2g-ledger-"));
  dirs.push(dir);
  const file = join(dir, "ledger.json");
  if (data) writeFileSync(file, JSON.stringify(data));
  return file;
}

describe("Smoke 范围守卫", () => {
  const smokeEnv = { P2G_EVAL_SMOKE: "1" };

  it("只允许 regression + 8 题 + off/answer", () => {
    expect(checkSmokeScope({ groups: ["regression"], limit: 8, knowledgeMode: "off", env: smokeEnv }).ok).toBe(true);
    expect(checkSmokeScope({ groups: ["regression"], limit: 8, knowledgeMode: "answer", env: smokeEnv }).ok).toBe(true);
  });

  it("提前动用未见集/历史缺陷集 → 拒绝", () => {
    expect(
      checkSmokeScope({ groups: ["unseen"], limit: 8, knowledgeMode: "off", env: smokeEnv }).blockers.map((item: any) => item.code),
    ).toContain("smoke_group_forbidden");
    expect(
      checkSmokeScope({ groups: ["regression", "defect"], limit: 8, knowledgeMode: "answer", env: smokeEnv }).blockers.map(
        (item: any) => item.code,
      ),
    ).toContain("smoke_group_forbidden");
  });

  it("题数不是 1–8 或模式非法 → 拒绝", () => {
    expect(
      checkSmokeScope({ groups: ["regression"], limit: 9, knowledgeMode: "off", env: smokeEnv }).blockers.map((item: any) => item.code),
    ).toContain("smoke_limit");
    expect(
      checkSmokeScope({ groups: ["regression"], limit: 8, knowledgeMode: "shadow", env: smokeEnv }).blockers.map(
        (item: any) => item.code,
      ),
    ).toContain("smoke_mode");
  });

  it("非 Smoke 运行不受该守卫限制", () => {
    expect(checkSmokeScope({ groups: ["unseen"], limit: 56, knowledgeMode: "answer", env: {} }).ok).toBe(true);
  });

  it("CLI 层：Smoke 指定 unseen → 退出码 3 且报 smoke_group_forbidden", () => {
    const out = mkdtempSync(join(tmpdir(), "p2g-smoke-"));
    dirs.push(out);
    const result = spawnSync(
      process.execPath,
      ["scripts/p2g-eval-runner.mjs", "--mode", "drill", "--knowledge", "off", "--groups", "unseen", "--limit", "8", "--out", out],
      {
        encoding: "utf8",
        timeout: 60_000,
        env: {
          ...process.env,
          P2G_EVAL_DRILL: "1",
          P2G_EVAL_SMOKE: "1",
          P2G_EVAL_WEB_URL: "http://127.0.0.1:1",
          P2G_EVAL_PB_URL: "http://127.0.0.1:1",
        },
      },
    );
    expect(result.status).toBe(3);
    expect(`${result.stdout}${result.stderr}`).toContain("smoke_group_forbidden");
  });
});

describe("跨重启预算账本", () => {
  it("缺账本/坏账本 → 拒绝", () => {
    expect(readLedger("")).toMatchObject({ ok: false, code: "ledger_missing" });
    const broken = tempLedger();
    writeFileSync(broken, "{not json");
    expect(readLedger(broken)).toMatchObject({ ok: false, code: "ledger_invalid" });
  });

  it("读取剩余额度；用尽或单次超剩余 → 拒绝", () => {
    const file = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 16, used: 6, runs: [] });
    const read = readLedger(file);
    expect(read.ok).toBe(true);
    expect(read.ledger!.remaining).toBe(10);
    expect(checkLedgerBudget({ ledger: read.ledger!, perRunProviderCalls: 8 }).ok).toBe(true);
    expect(
      checkLedgerBudget({ ledger: read.ledger!, perRunProviderCalls: 12 }).blockers.map((item: any) => item.code),
    ).toContain("cap_exceeds_ledger_remaining");

    const exhausted = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 16, used: 16, runs: [] });
    const readExhausted = readLedger(exhausted);
    expect(
      checkLedgerBudget({ ledger: readExhausted.ledger!, perRunProviderCalls: 1 }).blockers.map((item: any) => item.code),
    ).toContain("ledger_exhausted");
  });

  it("运行前预留：先按预留上限占账，异常退出也不会释放未知额度", () => {
    const file = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 18, used: 0, runs: [] });
    const before = readLedger(file).ledger!;
    const reserved = reserveLedger(file, { ledger: before, reserved: 9, runId: "r1", knowledgeMode: "off" });
    expect(reserved.used).toBe(9);
    expect(reserved.runs[0]).toMatchObject({ reserved: 9, providerCalls: null, accounting: "reserved" });
    /* 必须已写回磁盘（进程即使此刻被杀，预留仍生效） */
    expect(readLedger(file).ledger!.used).toBe(9);
  });

  it("运行后结算：计数确认 → 调整为实际；无法确认 → 保留预留", () => {
    const file = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 18, used: 0, runs: [] });
    const reserved = reserveLedger(file, { ledger: readLedger(file).ledger!, reserved: 9, runId: "r1", knowledgeMode: "off" });
    const settled = settleLedger(file, { ledger: reserved, runId: "r1", observed: 8, confirmed: true });
    expect(settled.used).toBe(8);
    expect(settled.runs[0]).toMatchObject({ providerCalls: 8, accounting: "server_delta", callsConfirmed: true });

    const file2 = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 18, used: 0, runs: [] });
    const reserved2 = reserveLedger(file2, { ledger: readLedger(file2).ledger!, reserved: 9, runId: "r2", knowledgeMode: "off" });
    const settled2 = settleLedger(file2, { ledger: reserved2, runId: "r2", observed: 9, confirmed: false });
    expect(settled2.used).toBe(9);
    expect(settled2.runs[0]).toMatchObject({ providerCalls: 9, accounting: "reserved_unknown", callsConfirmed: false });
  });

  it("两组累计：off 8 + answer 8 = 16，保留 2 次余量", () => {
    const file = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 18, used: 0, runs: [] });
    const offReserved = reserveLedger(file, { ledger: readLedger(file).ledger!, reserved: 9, runId: "r1", knowledgeMode: "off" });
    const offSettled = settleLedger(file, { ledger: offReserved, runId: "r1", observed: 8, confirmed: true });
    expect(offSettled.used).toBe(8);
    const answerReserved = reserveLedger(file, { ledger: readLedger(file).ledger!, reserved: 9, runId: "r2", knowledgeMode: "answer" });
    expect(answerReserved.used).toBe(17);
    const answerSettled = settleLedger(file, { ledger: answerReserved, runId: "r2", observed: 8, confirmed: true });
    expect(answerSettled.used).toBe(16);
    expect(answerSettled.runs).toHaveLength(2);
    expect(JSON.parse(readFileSync(file, "utf8")).used).toBe(16);
  });

  it("未预留直接结算 → 抛错（不允许绕过预留）", () => {
    const file = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 18, used: 0, runs: [] });
    expect(() =>
      settleLedger(file, { ledger: readLedger(file).ledger!, runId: "missing", observed: 8, confirmed: true }),
    ).toThrow(/预留记录/);
  });
});

describe("Provider 调用结算口径", () => {
  it("诊断不可达/计数缺失/计数回退 → 按预留预算计，不释放未知额度", () => {
    expect(settleProviderCalls({ diagnosticsOk: false, observed: null, reserved: 9 })).toMatchObject({
      confirmed: false,
      calls: 9,
      mode: "reserved_unknown",
    });
    expect(settleProviderCalls({ diagnosticsOk: true, observed: null, reserved: 9 })).toMatchObject({
      confirmed: false,
      calls: 9,
    });
    expect(settleProviderCalls({ diagnosticsOk: true, observed: -1, reserved: 9 })).toMatchObject({
      confirmed: false,
      calls: 9,
    });
  });

  it("计数确认 → 用服务端增量；高于预留时按实际计", () => {
    expect(settleProviderCalls({ diagnosticsOk: true, observed: 8, reserved: 9 })).toMatchObject({
      confirmed: true,
      calls: 8,
      mode: "server_delta",
    });
    expect(settleProviderCalls({ diagnosticsOk: true, observed: 12, reserved: 9 })).toMatchObject({
      confirmed: true,
      calls: 12,
    });
  });
});

