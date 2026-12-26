import "server-only";

import type { AgentProvider, AgentRequest, ProviderEvent } from "./types";
import { PROVIDER_DEFAULTS } from "./defaults";
import { streamOpenAICompatible, type OpenAICompatMessages } from "./openai-compat";

/**
 * DeepSeek 开放平台适配器（2026-12-15，主生成模型迁移）。
 *
 * 协议：OpenAI 兼容（`POST {base}/chat/completions`、SSE、Function Calling、`usage`）。
 * 与智谱适配器的差异（其余全部复用 `openai-compat`）：
 * - 默认 baseUrl `https://api.deepseek.com`、默认模型 `deepseek-flash`（最终值以环境变量为准）；
 * - **始终显式关闭思考**：请求体带 `thinking: { type: "disabled" }`（所有者 2026-12-15 要求）；
 * - **禁止自动回落**：即使配置了 `LEMO_AI_FALLBACK_MODEL` 也不使用（迁移初期不允许隐性换模型）；
 * - 解析缓存用量：`prompt_cache_hit_tokens` / `prompt_cache_miss_tokens`（或 `prompt_tokens_details.cached_tokens`）。
 *
 * 密钥只从 `LEMO_AI_API_KEY` 读取，不落库、不打印；错误体只保留短码。
 */

export const DEEPSEEK_DEFAULT_BASE_URL = PROVIDER_DEFAULTS.deepseek.baseUrl;
export const DEEPSEEK_DEFAULT_MODEL = PROVIDER_DEFAULTS.deepseek.model;

export type DeepSeekConfig = {
  baseUrl: string;
  model: string;
  /** 恒为空串：DeepSeek 适配器不支持自动回落 */
  fallbackModel: string;
  maxOutputTokens: number;
};

export function resolveDeepSeekConfig(
  env: Record<string, string | undefined> = process.env,
): DeepSeekConfig {
  const baseUrl = (env.LEMO_AI_BASE_URL ?? "").trim() || DEEPSEEK_DEFAULT_BASE_URL;
  const model = (env.LEMO_AI_MODEL ?? "").trim() || DEEPSEEK_DEFAULT_MODEL;
  const maxRaw = Number(env.LEMO_AI_MAX_OUTPUT_TOKENS ?? 2048);
  return {
    baseUrl,
    model,
    fallbackModel: "",
    maxOutputTokens: Number.isFinite(maxRaw) && maxRaw > 0 ? Math.floor(maxRaw) : 2048,
  };
}

/** DeepSeek 的错误文案（面向用户，短句，不含供应商内部字段）。 */
export const DEEPSEEK_MESSAGES: OpenAICompatMessages = {
  missingKey: "模型密钥未配置",
  rateLimited: "模型服务繁忙，请稍后再试",
  httpError: (status) => `模型服务异常（${status}）`,
  aborted: "模型响应超时或已取消",
  streamInterrupted: "模型服务异常（流中断）",
  emptyStream: "模型流为空",
  prematureEof: "模型流提前结束",
  transportInterrupted: "模型服务异常（连接中断）",
};

/** 显式关闭思考：DeepSeek 的推理档位默认可能开启，迁移期固定关闭以保证行为可比。 */
export function deepSeekExtraBody(): Record<string, unknown> {
  return { thinking: { type: "disabled" } };
}

export function createDeepSeekProvider(env: Record<string, string | undefined> = process.env): AgentProvider {
  const config = resolveDeepSeekConfig(env);
  return {
    complete(request: AgentRequest, signal: AbortSignal): AsyncGenerator<ProviderEvent> {
      return streamOpenAICompatible({
        providerName: "deepseek",
        request,
        signal,
        baseUrl: config.baseUrl,
        model: config.model,
        fallbackModel: "",
        extraBody: deepSeekExtraBody,
        messages: DEEPSEEK_MESSAGES,
        parseCacheUsage: true,
      });
    },
  };
}

/** 默认实例：按创建时的环境变量解析（与智谱适配器同样的"模块级单例"用法）。 */
export const deepseekProvider: AgentProvider = {
  complete(request, signal) {
    return createDeepSeekProvider().complete(request, signal);
  },
};
