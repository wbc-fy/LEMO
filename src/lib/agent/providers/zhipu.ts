import "server-only";

import type { AgentProvider, AgentRequest, ProviderEvent } from "./types";
import { PROVIDER_DEFAULTS } from "./defaults";
import { streamOpenAICompatible } from "./openai-compat";

/**
 * 智谱 OpenAI 兼容口适配器（历史兼容保留，2026-12-15 起主模型已迁移到 DeepSeek）。
 *
 * 保留原因：回滚路径与既有评测/历史结果的复现需要同一份实现；**但默认不启用自动回落**
 * （`LEMO_AI_FALLBACK_MODEL` 为空即禁止回落，2026-12-14 生产整改口径）。
 *
 * 行为与抽取共享实现前保持一致：GLM-4.5/6/7 显式 `thinking: { type: "disabled" }`，
 * 429/5xx 且配置了回落模型时才切换，错误文案逐字不变。
 */
export const zhipuProvider: AgentProvider = {
  complete(request, signal) {
    return streamZhipu(request, signal);
  },
};

export const ZHIPU_DEFAULT_BASE_URL = PROVIDER_DEFAULTS.zhipu.baseUrl;
export const ZHIPU_DEFAULT_MODEL = PROVIDER_DEFAULTS.zhipu.model;

/** GLM-4.5/4.6/4.7 支持思考档位；迁移期统一关闭，避免不可比的长思考。 */
export function zhipuSupportsThinking(model: string): boolean {
  return /^glm-4\.[567]/.test(model);
}

const ZHIPU_MESSAGES = {
  missingKey: "模型密钥未配置",
  rateLimited: "免费模型额度繁忙，请稍后再试",
  httpError: (status: number) => `模型服务异常（${status}）`,
  aborted: "模型响应超时或已取消",
  streamInterrupted: "模型服务异常（流中断）",
  emptyStream: "模型流为空",
  prematureEof: "模型流提前结束",
  transportInterrupted: "模型服务异常（连接中断）",
} as const;

async function* streamZhipu(request: AgentRequest, signal: AbortSignal): AsyncGenerator<ProviderEvent> {
  const base = (process.env.LEMO_AI_BASE_URL ?? ZHIPU_DEFAULT_BASE_URL).replace(/\/$/, "");
  const primary = process.env.LEMO_AI_MODEL ?? ZHIPU_DEFAULT_MODEL;
  /* 2026-12-14 生产整改：**没有默认回落模型**。未设置或显式置空都等于"禁止回落"。 */
  const fallback = (process.env.LEMO_AI_FALLBACK_MODEL ?? "").trim();

  yield* streamOpenAICompatible({
    providerName: "zhipu",
    request,
    signal,
    baseUrl: base,
    model: primary,
    fallbackModel: fallback,
    extraBody: (model) => (zhipuSupportsThinking(model) ? { thinking: { type: "disabled" } } : {}),
    messages: ZHIPU_MESSAGES,
    parseCacheUsage: false,
  });
}
