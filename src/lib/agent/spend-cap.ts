import "server-only";

import { pbBase } from "./auth";

/**
 * 费用控制（2026-12-14 生产整改，最小实现）。
 *
 * 目标：在既有「个人日额度 / 全站日额度 / 并发 / 评测预算」之外，再给一个
 * **按人民币金额**的兜底闸门。它不接供应商账单，只用 `agent_usage_requests`
 * 当日已结算的 token × 运维填写的单价做估算，在**模型调用之前**拦截。
 *
 * 铁律：
 * - 未设置 `LEMO_AI_SPEND_CAP_CNY` = 关闭，零网络、零行为变化；
 * - 设置了上限却没配单价、查询失败、响应结构不认识 → **fail-closed 503**，
 *   宁可本次对话失败，也不能"以为没超"就继续烧钱；
 * - 估算只用于熔断，不是账单，不写回任何账本、不改变额度结算。
 */

export type SpendCapConfig = {
  enabled: boolean;
  capCny: number;
  inputPricePer1kCny: number;
  outputPricePer1kCny: number;
  /** 配置无法执行的原因（enabled=true 时非 null 即 fail-closed）。 */
  issue: "invalid_cap" | "price_not_configured" | null;
};

export type DailyUsage = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  requests: number;
};

export type SpendCapDecision =
  | {
      ok: true;
      enabled: boolean;
      spentCny?: number;
      capCny?: number;
      remainingCny?: number;
    }
  | {
      ok: false;
      code: "spend_cap_exceeded" | "spend_unconfirmed";
      status: 429 | 503;
      message: string;
      reason: string;
      spentCny?: number;
      capCny?: number;
    };

function parsePrice(raw: string | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

export function resolveSpendCapConfig(
  env: Record<string, string | undefined> = process.env,
): SpendCapConfig {
  const inputPrice = parsePrice(env.LEMO_AI_INPUT_PRICE_CNY_PER_1K);
  const outputPrice = parsePrice(env.LEMO_AI_OUTPUT_PRICE_CNY_PER_1K);
  const rawCap = (env.LEMO_AI_SPEND_CAP_CNY ?? "").trim();

  if (!rawCap) {
    return {
      enabled: false,
      capCny: 0,
      inputPricePer1kCny: inputPrice ?? 0,
      outputPricePer1kCny: outputPrice ?? 0,
      issue: null,
    };
  }

  const cap = Number(rawCap);
  const capValid = Number.isFinite(cap) && cap >= 0;
  let issue: SpendCapConfig["issue"] = null;
  if (!capValid) issue = "invalid_cap";
  else if (inputPrice === null || outputPrice === null) issue = "price_not_configured";

  return {
    enabled: true,
    capCny: capValid ? cap : 0,
    inputPricePer1kCny: inputPrice ?? 0,
    outputPricePer1kCny: outputPrice ?? 0,
    issue,
  };
}

/** 输入/输出 token 分别按「元 / 1K token」计价后相加。 */
export function estimateSpendCny(
  usage: Pick<DailyUsage, "inputTokens" | "outputTokens">,
  config: Pick<SpendCapConfig, "inputPricePer1kCny" | "outputPricePer1kCny">,
): number {
  const input = Math.max(0, usage.inputTokens) / 1000;
  const output = Math.max(0, usage.outputTokens) / 1000;
  return input * config.inputPricePer1kCny + output * config.outputPricePer1kCny;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isDailyUsage(value: unknown): value is DailyUsage {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.date === "string" &&
    isNonNegativeInt(row.inputTokens) &&
    isNonNegativeInt(row.outputTokens) &&
    isNonNegativeInt(row.requests)
  );
}

function alert(message: string): void {
  /* 只输出金额/时间/原因，不含 uid、问题或回答正文。 */
  console.error(`[agent][spend-cap][ALERT] ${message}`);
}

/**
 * 调用前检查。`queryDailyUsage` 由调用方注入，便于单测用 fake 查询覆盖
 * "超限 / 查询失败 / 结构不合法" 三条路径，不依赖真实 PB。
 */
export async function checkSpendCap(options: {
  config: SpendCapConfig;
  queryDailyUsage: () => Promise<DailyUsage>;
  now?: () => Date;
}): Promise<SpendCapDecision> {
  const { config } = options;
  if (!config.enabled) return { ok: true, enabled: false };

  const at = (options.now?.() ?? new Date()).toISOString();
  if (config.issue) {
    alert(`at=${at} result=unconfirmed issue=${config.issue} cap=${config.capCny}`);
    return {
      ok: false,
      code: "spend_unconfirmed",
      status: 503,
      reason: config.issue,
      message: "费用额度暂无法确认，请稍后再试",
      capCny: config.capCny,
    };
  }

  let usage: DailyUsage;
  try {
    usage = await options.queryDailyUsage();
  } catch (error) {
    alert(`at=${at} result=unconfirmed issue=query_failed error=${String((error as Error)?.message ?? error)}`);
    return {
      ok: false,
      code: "spend_unconfirmed",
      status: 503,
      reason: "query_failed",
      message: "费用额度暂无法确认，请稍后再试",
      capCny: config.capCny,
    };
  }

  if (!isDailyUsage(usage)) {
    alert(`at=${at} result=unconfirmed issue=invalid_usage_response`);
    return {
      ok: false,
      code: "spend_unconfirmed",
      status: 503,
      reason: "invalid_usage_response",
      message: "费用额度暂无法确认，请稍后再试",
      capCny: config.capCny,
    };
  }

  const spentCny = estimateSpendCny(usage, config);
  if (spentCny >= config.capCny) {
    alert(
      `at=${at} result=exceeded date=${usage.date} spentCny=${spentCny.toFixed(4)} capCny=${config.capCny} ` +
        `input=${usage.inputTokens} output=${usage.outputTokens} requests=${usage.requests}`,
    );
    return {
      ok: false,
      code: "spend_cap_exceeded",
      status: 429,
      reason: "cap_exceeded",
      message: "小乐今日全站费用额度已用完，明天再来",
      spentCny,
      capCny: config.capCny,
    };
  }

  return {
    ok: true,
    enabled: true,
    spentCny,
    capCny: config.capCny,
    remainingCny: Math.max(0, config.capCny - spentCny),
  };
}

function internalHeaders(): Record<string, string> {
  const key = process.env.LEMO_INTERNAL_SECRET;
  return key ? { "X-Lemo-Internal-Key": key } : {};
}

/**
 * 从 PB 内部汇总路由读取当日 token。该路由只认内部凭证 + 登录态，
 * 返回的是全站当天已写入的 input/output token（含 reserved 行，未结算按 0 计）。
 */
export async function queryDailyUsage(token: string): Promise<DailyUsage> {
  const res = await fetch(`${pbBase()}/api/lemo/agent/usage`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...internalHeaders(),
    },
    body: JSON.stringify({ action: "summary" }),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`summary_http_${res.status}`);
  const body = (await res.json().catch(() => null)) as
    | { ok?: unknown; date?: unknown; inputTokens?: unknown; outputTokens?: unknown; requests?: unknown }
    | null;
  /* 缺字段/类型不对 = 无法确认，不能按 0 处理（否则上限形同虚设）。 */
  if (
    !body ||
    body.ok !== true ||
    typeof body.date !== "string" ||
    !isNonNegativeInt(body.inputTokens) ||
    !isNonNegativeInt(body.outputTokens) ||
    !isNonNegativeInt(body.requests)
  ) {
    throw new Error("summary_body_invalid");
  }
  return {
    date: body.date,
    inputTokens: body.inputTokens,
    outputTokens: body.outputTokens,
    requests: body.requests,
  };
}
