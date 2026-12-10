import "server-only";

/**
 * P2-G R1/R5：Provider 调用计数（只做观测，不改变调用行为）。
 *
 * 为什么需要它：评测必须区分「Agent 提问次数」「实际 Provider HTTP 调用次数」
 * 「回落次数」「失败/取消」，否则会把一次回答当成一次模型调用、或把回落样本
 * 混进 A/B 对照。计数挂在模块级，进程内单调累加；`/api/agent/diagnostics` 只读导出。
 *
 * 不含任何密钥、提示词或回答内容。
 */
export type ProviderCallStats = {
  /** 主模型 HTTP 调用次数（含失败） */
  primaryCalls: number;
  /** 回落模型 HTTP 调用次数（含失败） */
  fallbackCalls: number;
  /** 因 429/5xx 触发回落的次数 */
  fallbackTriggered: number;
  /** 主模型返回 429 的次数 */
  rateLimited: number;
  /** 调用抛错（网络层）的次数 */
  transportErrors: number;
  startedAt: string;
};

const state: ProviderCallStats = {
  primaryCalls: 0,
  fallbackCalls: 0,
  fallbackTriggered: 0,
  rateLimited: 0,
  transportErrors: 0,
  startedAt: new Date().toISOString(),
};

export function recordProviderCall(kind: "primary" | "fallback"): void {
  if (kind === "primary") state.primaryCalls += 1;
  else state.fallbackCalls += 1;
}

export function recordFallbackTriggered(): void {
  state.fallbackTriggered += 1;
}

export function recordRateLimited(): void {
  state.rateLimited += 1;
}

export function recordTransportError(): void {
  state.transportErrors += 1;
}

export function providerCallStats(): ProviderCallStats {
  return { ...state };
}

/** 测试用：清空计数，避免跨用例串味。 */
export function resetProviderCallStats(): void {
  state.primaryCalls = 0;
  state.fallbackCalls = 0;
  state.fallbackTriggered = 0;
  state.rateLimited = 0;
  state.transportErrors = 0;
  state.startedAt = new Date().toISOString();
}
