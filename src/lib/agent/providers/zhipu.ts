import "server-only";

import { consumeProviderCallBudget } from "../eval-budget";
import { recordFallbackTriggered, recordProviderCall, recordRateLimited, recordTransportError } from "../provider-stats";
import type { AgentProvider, AgentRequest, ChatMessage, ProviderEvent } from "./types";
import { ProviderError } from "./types";

/** 智谱 OpenAI 兼容口适配器。免费档限流（429）不自动切付费，避免意外费用。 */
export const zhipuProvider: AgentProvider = {
  complete(request, signal) {
    return streamZhipu(request, signal);
  },
};

function toWire(m: ChatMessage): Record<string, unknown> {
  if (m.role === "assistant" && m.toolCalls?.length) {
    return {
      role: "assistant",
      content: m.content || null,
      tool_calls: m.toolCalls.map((t) => ({
        id: t.id,
        type: "function",
        function: { name: t.name, arguments: t.arguments },
      })),
    };
  }
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  return { role: m.role, content: m.content };
}

/** Retry-After：秒数或 HTTP 日期；只保留折算后的毫秒，不保留原文。 */
function retryAfterMsOf(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

/** 业务错误码/类型只保留短码，避免把响应原文或敏感字段带进日志/SSE。 */
function shortCodeOf(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const code = String(value).replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 64);
  return code || null;
}

async function readErrorMeta(
  res: Response,
): Promise<{ providerCode: string | null; providerType: string | null; retryAfterMs: number | null }> {
  const retryAfterMs = retryAfterMsOf(res.headers.get("retry-after"));
  let providerCode: string | null = null;
  let providerType: string | null = null;
  try {
    const body = (await res.clone().json()) as { error?: { code?: unknown; type?: unknown }; code?: unknown } | null;
    providerCode = shortCodeOf(body?.error?.code ?? body?.code);
    providerType = shortCodeOf(body?.error?.type);
  } catch {
    /* 非 JSON 错误体：只保留状态码与 Retry-After */
  }
  return { providerCode, providerType, retryAfterMs };
}

async function* streamZhipu(request: AgentRequest, signal: AbortSignal): AsyncGenerator<ProviderEvent> {
  const key = process.env.LEMO_AI_API_KEY ?? "";
  if (!key) throw new ProviderError("模型密钥未配置", 503);
  const base = (process.env.LEMO_AI_BASE_URL ?? "https://open.bigmodel.cn/api/paas/v4").replace(/\/$/, "");
  const primary = process.env.LEMO_AI_MODEL ?? "glm-4.7-flash";
  // 免费→免费回落（方案只禁免费→付费）：4.7 免费池拥堵(1305)/5xx 时落老免费模型
  const fallback = process.env.LEMO_AI_FALLBACK_MODEL ?? "glm-4-flash-250414";
  const supportsThinking = (m: string) => /^glm-4\.[567]/.test(m);
  const call = async (model: string, kind: "primary" | "fallback") => {
    /* P2-G S1：评测预算在**发请求之前**扣减；用尽即拒绝，不再发出模型调用。
       未设置 LEMO_AI_EVAL_CALL_BUDGET 时该函数直接放行，生产额度机制不受影响。 */
    const budget = consumeProviderCallBudget();
    if (!budget.ok) {
      throw new ProviderError(`评测调用预算已用尽（上限 ${budget.limit} 次）`, 429);
    }
    /* P2-G R1/R5：只计数，不改变重试/回落行为。 */
    recordProviderCall(kind);
    try {
      const response = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: request.messages.map(toWire),
          tools: request.tools.length
            ? request.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }))
            : undefined,
          stream: true,
          stream_options: { include_usage: true },
          max_tokens: Number(process.env.LEMO_AI_MAX_OUTPUT_TOKENS ?? 2048),
          ...(supportsThinking(model) ? { thinking: { type: "disabled" } } : {}),
        }),
        signal,
      });
      if (response.status === 429) recordRateLimited();
      return response;
    } catch (error) {
      if (!signal.aborted) recordTransportError();
      throw error;
    }
  };
  let res = await call(primary, "primary");
  if ((res.status === 429 || res.status >= 500) && fallback && fallback !== primary) {
    recordFallbackTriggered();
    res = await call(fallback, "fallback");
  }
  if (res.status === 429) {
    const meta = await readErrorMeta(res);
    throw new ProviderError("免费模型额度繁忙，请稍后再试", 429, meta);
  }
  if (!res.ok || !res.body) {
    const meta = await readErrorMeta(res);
    throw new ProviderError(`模型服务异常（${res.status}）`, res.status, meta);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const acc = new Map<number, { id: string; name: string; args: string }>();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        const payload = t.slice(5).trim();
        if (payload === "[DONE]") continue;
        let j: {
          choices?: { delta?: { content?: string; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        try {
          j = JSON.parse(payload);
        } catch {
          continue;
        }
        if (j.usage) {
          yield { kind: "usage", input: j.usage.prompt_tokens ?? 0, output: j.usage.completion_tokens ?? 0 };
        }
        const delta = j.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.content) yield { kind: "text", text: delta.content };
        for (const tc of delta.tool_calls ?? []) {
          const idx = tc.index ?? 0;
          const cur = acc.get(idx) ?? { id: "", name: "", args: "" };
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.name += tc.function.name;
          if (tc.function?.arguments) cur.args += tc.function.arguments;
          acc.set(idx, cur);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  for (const [, t] of [...acc.entries()].sort((a, b) => a[0] - b[0])) {
    if (t.name) yield { kind: "tool", id: t.id || `call_${t.name}`, name: t.name, args: t.args };
  }
  yield { kind: "finish" };
}