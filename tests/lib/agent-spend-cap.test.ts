import { describe, expect, it, vi } from "vitest";

import {
  checkSpendCap,
  estimateSpendCny,
  resolveSpendCapConfig,
  type DailyUsage,
  type SpendCapConfig,
} from "../../src/lib/agent/spend-cap";

/**
 * 人民币日费用上限（2026-12-14 生产整改）：
 * - 未配置 = 关闭，零查询；
 * - 超限 429、无法确认 503（fail-closed）；
 * - 只按注入的 fake 查询做估算，不接外部账单、不写账本。
 */

function enabledConfig(patch: Partial<SpendCapConfig> = {}): SpendCapConfig {
  return {
    enabled: true,
    capCny: 10,
    inputPricePer1kCny: 0.1,
    outputPricePer1kCny: 0.2,
    issue: null,
    ...patch,
  };
}

function usage(inputTokens: number, outputTokens: number): DailyUsage {
  return { date: "2026-12-14", inputTokens, outputTokens, requests: 10 };
}

describe("费用上限配置", () => {
  it("未设置 = 关闭，不要求单价", () => {
    const config = resolveSpendCapConfig({});
    expect(config.enabled).toBe(false);
    expect(config.issue).toBeNull();
  });

  it("非法上限、缺单价都标记为无法执行（调用时 fail-closed）", () => {
    expect(resolveSpendCapConfig({ LEMO_AI_SPEND_CAP_CNY: "abc" }).issue).toBe("invalid_cap");
    expect(resolveSpendCapConfig({ LEMO_AI_SPEND_CAP_CNY: "-1" }).issue).toBe("invalid_cap");
    expect(
      resolveSpendCapConfig({
        LEMO_AI_SPEND_CAP_CNY: "5",
        LEMO_AI_INPUT_PRICE_CNY_PER_1K: "0.1",
      }).issue,
    ).toBe("price_not_configured");
  });

  it("0 元是合法上限（紧急熔断 = 一律拦截）", () => {
    const config = resolveSpendCapConfig({
      LEMO_AI_SPEND_CAP_CNY: "0",
      LEMO_AI_INPUT_PRICE_CNY_PER_1K: "0.1",
      LEMO_AI_OUTPUT_PRICE_CNY_PER_1K: "0.2",
    });
    expect(config).toMatchObject({ enabled: true, capCny: 0, issue: null });
  });
});

describe("费用估算", () => {
  it("输入/输出分别按元/1K token 计价后相加", () => {
    expect(estimateSpendCny({ inputTokens: 1000, outputTokens: 500 }, enabledConfig())).toBeCloseTo(0.2, 10);
    expect(estimateSpendCny({ inputTokens: 0, outputTokens: 0 }, enabledConfig())).toBe(0);
  });
});

describe("调用前检查", () => {
  it("关闭时不查询、直接放行", async () => {
    const query = vi.fn(async () => usage(1_000_000, 0));
    const decision = await checkSpendCap({ config: resolveSpendCapConfig({}), queryDailyUsage: query });
    expect(decision).toEqual({ ok: true, enabled: false });
    expect(query).not.toHaveBeenCalled();
  });

  it("低于上限：放行并给出已用/余额", async () => {
    const decision = await checkSpendCap({
      config: enabledConfig({ capCny: 10 }),
      queryDailyUsage: async () => usage(10_000, 5_000), // 1 + 1 = 2 元
    });
    expect(decision).toMatchObject({ ok: true, enabled: true, spentCny: 2, capCny: 10, remainingCny: 8 });
  });

  it("达到或超过上限：429", async () => {
    for (const row of [usage(50_000, 25_000), usage(100_000, 100_000)]) {
      const decision = await checkSpendCap({ config: enabledConfig({ capCny: 10 }), queryDailyUsage: async () => row });
      expect(decision).toMatchObject({ ok: false, code: "spend_cap_exceeded", status: 429 });
    }
  });

  it("0 元上限：即使当日零消耗也拦截", async () => {
    const decision = await checkSpendCap({
      config: enabledConfig({ capCny: 0 }),
      queryDailyUsage: async () => usage(0, 0),
    });
    expect(decision).toMatchObject({ ok: false, code: "spend_cap_exceeded", status: 429 });
  });

  it("查询失败 / 响应结构不合法：503 fail-closed", async () => {
    const failed = await checkSpendCap({
      config: enabledConfig(),
      queryDailyUsage: async () => {
        throw new Error("pb down");
      },
    });
    expect(failed).toMatchObject({ ok: false, code: "spend_unconfirmed", status: 503, reason: "query_failed" });

    const malformed = await checkSpendCap({
      config: enabledConfig(),
      queryDailyUsage: async () => ({ date: "2026-12-14", inputTokens: -1, outputTokens: 0, requests: 0 }),
    });
    expect(malformed).toMatchObject({ ok: false, code: "spend_unconfirmed", status: 503, reason: "invalid_usage_response" });
  });

  it("配置无法执行（缺单价/非法值）：不查询、直接 503", async () => {
    const query = vi.fn(async () => usage(0, 0));
    const decision = await checkSpendCap({
      config: resolveSpendCapConfig({
        LEMO_AI_SPEND_CAP_CNY: "5",
        LEMO_AI_INPUT_PRICE_CNY_PER_1K: "0.1",
      }),
      queryDailyUsage: query,
    });
    expect(decision).toMatchObject({ ok: false, code: "spend_unconfirmed", status: 503, reason: "price_not_configured" });
    expect(query).not.toHaveBeenCalled();
  });
});
