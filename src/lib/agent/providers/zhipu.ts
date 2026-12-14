import "server-only";

import { consumeProviderCallBudget } from "../eval-budget";
import { recordFallbackTriggered, recordProviderCall, recordRateLimited, recordTransportError } from "../provider-stats";
import type { AgentProvider, AgentRequest, ChatMessage, ProviderEvent, ProviderTiming } from "./types";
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
  /* 免费→免费回落（方案只禁免费→付费）：4.7 免费池拥堵(1305)/5xx 时落老免费模型。
     2026-12-14 生产整改：**没有默认回落模型**。未设置或显式置空都等于"禁止回落"，
     避免 compose/代码层的默认值把"空回落"悄悄变回"未授权回落模型"。 */
  const fallback = (process.env.LEMO_AI_FALLBACK_MODEL ?? "").trim();
  const supportsThinking = (m: string) => /^glm-4\.[567]/.test(m);
  /* 说明（S4 限制）：timing 只描述"本次 complete() 一次生成"的阶段。
     若将来启用回落，同一对象里会同时包含主模型与回落两次 HTTP 请求，
     headersMs/firstSseDataMs 取第一次非空值、httpStatus 取最后一次响应，
     不能当作单请求的精确指标。真实 Smoke 禁止回落，故本阶段不拆分。 */
  const startedMs = Date.now();
  const timing: ProviderTiming = {
    stage: "done",
    httpStatus: null,
    requestStartedAt: new Date(startedMs).toISOString(),
    headersMs: null,
    firstSseDataMs: null,
    firstTextMs: null,
    endedMs: null,
    doneMs: null,
    aborted: false,
    errorKind: null,
  };
  const elapsed = () => Date.now() - startedMs;
  const wasTimeout = () => (signal.reason as { name?: string } | undefined)?.name === "TimeoutError";
  const abortStage = (): ProviderTiming["stage"] => {
    if (timing.headersMs === null) return "headers_timeout";
    if (timing.firstSseDataMs === null) return "sse_timeout";
    if (timing.firstTextMs === null) return "text_timeout";
    return "stream_interrupted";
  };
  const abortError = (message: string, status: number) => {
    timing.aborted = true;
    /* 用户主动取消不能用 timeout 阶段冒充：只有 TimeoutError 才落到 *_timeout。 */
    timing.stage = wasTimeout() ? abortStage() : "cancelled";
    timing.endedMs = elapsed();
    timing.errorKind = wasTimeout() ? "timeout" : "cancelled";
    return new ProviderError(message, status, { timing: { ...timing } });
  };
  const streamEndError = (stage: "empty_stream" | "premature_eof", message: string) => {
    timing.stage = stage;
    timing.errorKind = "stream_error";
    timing.endedMs = elapsed();
    return new ProviderError(message, 502, { timing: { ...timing } });
  };

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const call = async (model: string, kind: "primary" | "fallback") => {
    /* P2-G S1：评测预算在**发请求之前**扣减；用尽即拒绝，不再发出模型调用。
       未设置 LEMO_AI_EVAL_CALL_BUDGET 时该函数直接放行，生产额度机制不受影响。 */
    const budget = consumeProviderCallBudget();
    if (!budget.ok) {
      timing.stage = "http_error";
      timing.errorKind = "http_error";
      timing.endedMs = elapsed();
      throw new ProviderError(`评测调用预算已用尽（上限 ${budget.limit} 次）`, 429, { timing: { ...timing } });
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
      if (timing.headersMs === null) timing.headersMs = elapsed();
      timing.httpStatus = response.status;
      if (response.status === 429) recordRateLimited();
      return response;
    } catch (error) {
      if (!signal.aborted) recordTransportError();
      throw error;
    }
  };

  try {
    let res = await call(primary, "primary");
    if ((res.status === 429 || res.status >= 500) && fallback && fallback !== primary) {
      recordFallbackTriggered();
      res = await call(fallback, "fallback");
    }
    if (res.status === 429) {
      const meta = await readErrorMeta(res);
      timing.stage = "http_error";
      timing.errorKind = "http_error";
      timing.endedMs = elapsed();
      throw new ProviderError("免费模型额度繁忙，请稍后再试", 429, { ...meta, timing: { ...timing } });
    }
    if (!res.ok || !res.body) {
      const meta = await readErrorMeta(res);
      timing.stage = "http_error";
      timing.errorKind = "http_error";
      timing.endedMs = elapsed();
      throw new ProviderError(`模型服务异常（${res.status}）`, res.status, { ...meta, timing: { ...timing } });
    }

    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let sawData = false;
    let sawDone = false;
    const acc = new Map<number, { id: string; name: string; args: string }>();
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (signal.aborted) throw abortError("模型响应超时或已取消", 504);
        timing.stage = "stream_interrupted";
        timing.errorKind = "stream_error";
        timing.endedMs = elapsed();
        throw new ProviderError("模型服务异常（流中断）", 502, { timing: { ...timing } });
      }
      if (chunk.done) break;
      buf += decoder.decode(chunk.value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        sawData = true;
        if (timing.firstSseDataMs === null) timing.firstSseDataMs = elapsed();
        const payload = t.slice(5).trim();
        if (payload === "[DONE]") {
          sawDone = true;
          continue;
        }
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
        if (delta.content) {
          if (timing.firstTextMs === null) timing.firstTextMs = elapsed();
          yield { kind: "text", text: delta.content };
        }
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
    if (!sawData) throw streamEndError("empty_stream", "模型流为空");
    if (!sawDone) throw streamEndError("premature_eof", "模型流提前结束");
    timing.doneMs = elapsed();
    timing.endedMs = timing.doneMs;
    timing.stage = "done";
    timing.errorKind = null;
    yield { kind: "timing", timing: { ...timing } };
    for (const [, t] of [...acc.entries()].sort((a, b) => a[0] - b[0])) {
      if (t.name) yield { kind: "tool", id: t.id || `call_${t.name}`, name: t.name, args: t.args };
    }
    yield { kind: "finish" };
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal.aborted) throw abortError("模型响应超时或已取消", 504);
    timing.stage = "stream_interrupted";
    timing.errorKind = "stream_error";
    timing.endedMs = elapsed();
    throw new ProviderError("模型服务异常（连接中断）", 502, { timing: { ...timing } });
  } finally {
    reader?.releaseLock();
  }
}
