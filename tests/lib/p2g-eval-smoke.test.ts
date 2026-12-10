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
  writeLedger,
} from "../../scripts/p2g-eval-runner.mjs";

/**
 * 真实 Smoke 的范围与预算账本（S1/S3 收尾）。
 *
 * 两块硬约束：
 *  1. Smoke 只允许 8 道公开回归题，不得提前动用 56 题未见集；
 *  2. 预算账本跨进程累计，避免"重启服务 → 计数归零 → 又能多调几次"。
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

  it("落账累计：两次运行后 used 相加，并保留每次运行记录", () => {
    const file = tempLedger({ batchId: "smoke-1", authorizedProviderCalls: 16, used: 0, runs: [] });
    const first = readLedger(file).ledger!;
    const afterFirst = writeLedger(file, { ledger: first, delta: 8, runId: "r1", knowledgeMode: "off", providerCalls: 8 });
    expect(afterFirst.used).toBe(8);
    const second = readLedger(file).ledger!;
    const afterSecond = writeLedger(file, { ledger: second, delta: 8, runId: "r2", knowledgeMode: "answer", providerCalls: 8 });
    expect(afterSecond.used).toBe(16);
    expect(afterSecond.runs).toHaveLength(2);
    /* 落盘内容与返回值一致（原子写：先 tmp 再 rename） */
    expect(JSON.parse(readFileSync(file, "utf8")).used).toBe(16);
  });
});
