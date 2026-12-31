import "server-only";

import { PROVIDER_DEFAULTS } from "./defaults";
import { COMPAT_MESSAGES, streamOpenAICompatible } from "./openai-compat";
import type { AgentProvider } from "./types";

const messages = { ...COMPAT_MESSAGES, rateLimited: "免费模型额度繁忙，请稍后再试" };

/** 共用流式传输、工具调用和预算。智谱维持纯文本输入，仅保留原有免费模型回落。 */
export const zhipuProvider: AgentProvider = {
  async *complete(request, signal) {
    yield* streamOpenAICompatible({
      providerName: "zhipu",
      request: {
        tools: request.tools,
        // 智谱不发送图片或 response_format，工具消息和调用结果由共享协议转换。
        messages: request.messages.map((m) => m.role === "user" ? { role: m.role, content: m.content } : m),
      },
      signal,
      baseUrl: process.env.LEMO_AI_BASE_URL ?? PROVIDER_DEFAULTS.zhipu.baseUrl,
      model: process.env.LEMO_AI_MODEL ?? PROVIDER_DEFAULTS.zhipu.model,
      fallbackModel: process.env.LEMO_AI_FALLBACK_MODEL ?? "glm-4-flash-250414",
      extraBody: (model) => /^glm-4\.[567]/.test(model) ? { thinking: { type: "disabled" } } : {},
      messages,
    });
  },
};
