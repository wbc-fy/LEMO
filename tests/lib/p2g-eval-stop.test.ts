// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  accountingOf,
  checkPacing,
  forcedStopReason,
  runDisposition,
  usageIsUnknown,
} from "../../scripts/p2g-eval-runner.mjs";

/**
 * 首次真实 Smoke 暴露的 3 个运行器缺陷（仅用 fake provider/fake web 验证，不调真实接口）：
 *  1. 429/401/403/超时等强制停止条件要停止后续请求；
 *  2. Smoke 未完整完成要返回非零退出码；
 *  3. usageState/usageKnown 为 unknown 时不能按 0 token 认定已确认用量。
 */

function errorRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "held-001",
    completed: false,
    status: 200,
    aborted: false,
    errorSeen: true,
    errors: [
      {
        message: "免费模型额度繁忙，请稍后再试",
        providerStatus: 429,
        providerCode: "1305",
        retryAfterMs: 7000,
      },
    ],
    inputTokens: 0,
    outputTokens: 0,
    usageState: "unknown",
    usageKnown: false,
    ...overrides,
  };
}

describe("强制停止判定", () => {
  it("正常完成不停止", () => {
    expect(forcedStopReason({ status: 200, completed: true, errors: [] })).toBeNull();
  });

  it("HTTP 429/401/403（含 Provider 状态）返回停止原因", () => {
    expect(forcedStopReason(errorRow())).toBe("http_429");
    expect(forcedStopReason(errorRow({ errors: [{ message: "x", providerStatus: 401 }] }))).toBe("http_401");
    expect(forcedStopReason(errorRow({ errors: [{ message: "x", providerStatus: 403 }] }))).toBe("http_403");
    expect(forcedStopReason(errorRow({ status: 429, errors: [] }))).toBe("http_429");
  });

  it("客户端超时与其它 Provider 错误同样停止", () => {
    expect(forcedStopReason({ status: 200, completed: false, aborted: true, errors: [] })).toBe("timeout");
    expect(forcedStopReason(errorRow({ aborted: true, errors: [{ message: "boom" }] }))).toBe("timeout");
    expect(forcedStopReason(errorRow({ errors: [{ message: "boom" }] }))).toBe("provider_error");
    expect(forcedStopReason({ status: 200, completed: false, errorSeen: false, errors: [] })).toBe(
      "incomplete_response",
    );
  });

  it("停止后不再尝试剩余题目：attempted < requested 即未完成", () => {
    const first = errorRow();
    const disposition = runDisposition({
      requested: 8,
      results: [first],
      stopReason: "http_429",
    });
    expect(disposition).toEqual({
      requested: 8,
      attempted: 1,
      completed: 0,
      incomplete: true,
      stopReason: "http_429",
    });
  });

  it("完整完成才不是 incomplete", () => {
    const rows = Array.from({ length: 8 }, (_, index) => ({
      id: `held-00${index + 1}`,
      completed: true,
      status: 200,
      errors: [],
    }));
    expect(runDisposition({ requested: 8, results: rows }).incomplete).toBe(false);
    expect(runDisposition({ requested: 8, results: rows.slice(0, 7) }).incomplete).toBe(true);
    expect(
      runDisposition({ requested: 8, results: [...rows.slice(0, 7), { ...rows[7], completed: false }] }).incomplete,
    ).toBe(true);
  });
});

describe("串行请求间隔守卫", () => {
  it("Smoke 默认不得低于 30s；测试路径需显式 allow-fast", () => {
    expect(checkPacing({ intervalMs: 30_000, smoke: true }).ok).toBe(true);
    expect(checkPacing({ intervalMs: 29_999, smoke: true }).blockers.map((item: any) => item.code)).toContain(
      "interval_too_short",
    );
    expect(checkPacing({ intervalMs: 0, smoke: true }).blockers.map((item: any) => item.code)).toContain(
      "interval_too_short",
    );
    expect(checkPacing({ intervalMs: 0, smoke: true, allowFast: true }).ok).toBe(true);
    expect(checkPacing({ intervalMs: -1, smoke: true }).blockers.map((item: any) => item.code)).toContain(
      "interval_invalid",
    );
    expect(checkPacing({ intervalMs: 1.5, smoke: true }).blockers.map((item: any) => item.code)).toContain(
      "interval_invalid",
    );
  });
});

describe("未知用量口径", () => {
  it("usageState/usageKnown 任一未确认即 unknown，0 token 不算已确认", () => {
    expect(usageIsUnknown(errorRow())).toBe(true);
    expect(usageIsUnknown(errorRow({ usageKnown: true, usageState: "unknown" }))).toBe(true);
    expect(usageIsUnknown(errorRow({ usageKnown: false, usageState: "complete" }))).toBe(true);
    expect(usageIsUnknown(errorRow({ usageKnown: true, usageState: "complete", inputTokens: 0, outputTokens: 0 }))).toBe(
      false,
    );
  });

  it("8 条 unknown 样本：unknownUsage=8，金额不确认，不把 0 当真实消耗", () => {
    const rows = Array.from({ length: 8 }, () => errorRow());
    const accounting = accountingOf(rows, { inPerMTok: 0, outPerMTok: 0 });
    expect(accounting).toMatchObject({
      agentRequests: 8,
      failures: 8,
      unknownUsage: 8,
      knownUsageSamples: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCost: null,
    });
    expect(accounting.costNote).toContain("用量未知");
  });

  it("已知/未知混合：只累加已确认 token，unknown 单独计数", () => {
    const known = {
      id: "held-002",
      completed: true,
      status: 200,
      errors: [],
      inputTokens: 120,
      outputTokens: 40,
      usageState: "complete",
      usageKnown: true,
    };
    const accounting = accountingOf([known, errorRow()], { inPerMTok: 1, outPerMTok: 1 });
    expect(accounting).toMatchObject({
      unknownUsage: 1,
      knownUsageSamples: 1,
      inputTokens: 120,
      outputTokens: 40,
      estimatedCost: null,
    });
  });
});
