import "server-only";

import { consumeProviderCallBudget } from "../eval-budget";
import {
  recordCacheUsage,
  recordFallbackTriggered,
  recordProviderCall,
  recordRateLimited,
  recordTransportError,
} from "../provider-stats";
import type { AgentRequest, ChatMessage, ProviderEvent, ProviderTiming } from "./types";
import { ProviderError } from "./types";

/**
 * OpenAI 兼容 Chat Completions 的**共享流式实现**（2026-12-15 抽取）。
 *
 * 目的：智谱与 DeepSeek 都是 OpenAI 兼容协议（`POST {base}/chat/completions`、SSE `data:` 帧、
 * `tool_calls` 增量累积、`usage` 统计），把差异（默认 baseUrl、模型名、`thinking` 参数、
 * 错误文案、是否允许回落）参数化，避免两份几乎相同的流式代码各自漂移。
 *
 * 不变量（两家共同遵守，改这里等于同时改两家，必须跑两套契约测试）：
 * - 只在**发请求前**扣评测预算；未配置预算时直接放行（生产额度机制不受影响）；
 * - 429 记 `rateLimited`、传输层异常记 `transportError`，只计数不改行为；
 * - 分阶段耗时（请求头/首个 SSE/首字/完成）与超时/取消分类保持既有语义；
 * - 上游错误体只保留短错误码与类型，**不保留响应原文**（避免把敏感字段带进日志/SSE）。
 */

/** 每家供应商的文案与回落策略；文案会进入 SSE 与日志，必须是面向用户的短句。 */
export type OpenAICompatMessages = {
  missingKey: string;
  /** 429（无回落或回落也失败） */
  rateLimited: string;
  /** 其它非 2xx */
  httpError: (status: number) => string;
  /** 超时或被取消 */
  aborted: string;
  /** 读流中断 */
  streamInterrupted: string;
  /** 流里一帧 data 都没有 */
  emptyStream: string;
  /** 没有收到 [DONE] 就结束 */
  prematureEof: string;
  /** 非流式的连接异常 */
  transportInterrupted: string;
};

/** 兼容通道共用错误文案（面向用户，短句，不含供应商内部字段）。 */
export const COMPAT_MESSAGES: OpenAICompatMessages = {
  missingKey: "模型密钥未配置",
  rateLimited: "模型服务繁忙，请稍后再试",
  httpError: (status) => `模型服务异常（${status}）`,
  aborted: "模型响应超时或已取消",
  streamInterrupted: "模型服务异常（流中断）",
  emptyStream: "模型流为空",
  prematureEof: "模型流提前结束",
  transportInterrupted: "模型服务异常（连接中断）",
};

export type OpenAICompatOptions = {
  /** 供错误信息与审计使用的供应商标识（不进入用户可见文本） */
  providerName: string;
  request: AgentRequest;
  signal: AbortSignal;
  baseUrl: string;
  model: string;
  /** 空字符串 = 禁止回落（DeepSeek 恒为空） */
  fallbackModel: string;
  /** 附加请求体（例如 `thinking: { type: "disabled" }`）；按模型决定时传函数 */
  extraBody?: (model: string) => Record<string, unknown>;
  messages: OpenAICompatMessages;
  /** 是否解析缓存用量（DeepSeek 的 `prompt_cache_hit_tokens` / OpenAI 的 `prompt_tokens_details.cached_tokens`） */
  parseCacheUsage?: boolean;
};

type UsageShape = {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
};

type ChunkShape = {
  choices?: {
    delta?: {
      content?: string;
      tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
    };
  }[];
  usage?: UsageShape;
};

/** 历史消息 → OpenAI 线上格式（工具调用与工具结果两种特殊形状）。 */
export function toWire(m: ChatMessage): Record<string, unknown> {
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
  if (m.role === "user" && m.image) {
    return { role: "user", content: [
      { type: "text", text: m.content },
      { type: "image_url", image_url: { url: m.image } },
    ] };
  }
  return { role: m.role, content: m.content };
}

/** Retry-After：秒数或 HTTP 日期；只保留折算后的毫秒，不保留原文。 */
export function retryAfterMsOf(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

/** 业务错误码/类型只保留短码，避免把响应原文或敏感字段带进日志/SSE。 */
export function shortCodeOf(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const code = String(value).replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 64);
  return code || null;
}

export async function readErrorMeta(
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

/** 缓存命中/未命中 token：两家字段名不同，统一解析成一对数字（缺省不猜测）。 */
export function cacheUsageOf(usage: UsageShape | undefined): { hit: number; miss: number } | null {
  if (!usage) return null;
  const hitRaw = usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens;
  const missRaw = usage.prompt_cache_miss_tokens;
  const hit = typeof hitRaw === "number" && Number.isFinite(hitRaw) && hitRaw >= 0 ? Math.floor(hitRaw) : null;
  const miss = typeof missRaw === "number" && Number.isFinite(missRaw) && missRaw >= 0 ? Math.floor(missRaw) : null;
  if (hit === null && miss === null) return null;
  return { hit: hit ?? 0, miss: miss ?? 0 };
}

export async function* streamOpenAICompatible(
  opts: OpenAICompatOptions,
): AsyncGenerator<ProviderEvent> {
  const { request, signal, baseUrl: rawBase, model: primary, messages } = opts;
  const key = process.env.LEMO_AI_API_KEY ?? "";
  if (!key) throw new ProviderError(messages.missingKey, 503);
  const base = rawBase.replace(/\/$/, "");
  const fallback = opts.fallbackModel.trim();
  const extraBody = opts.extraBody ?? (() => ({}));

  /* timing 只描述"本次 complete() 一次生成"的阶段；若启用回落，同一对象里会同时包含两次
     HTTP 请求：headersMs/firstSseDataMs 取第一次非空值，httpStatus 取最后一次响应，
     不能当作单请求的精确指标。真实评测禁止回落，故本阶段不拆分。 */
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
    /* 用户主动取消不能冒充 timeout 阶段：只有 TimeoutError 才落到 *_timeout。 */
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
    /* 评测预算在**发请求之前**扣减；用尽即拒绝，不再发出模型调用。 */
    const budget = consumeProviderCallBudget();
    if (!budget.ok) {
      timing.stage = "http_error";
      timing.errorKind = "http_error";
      timing.endedMs = elapsed();
      throw new ProviderError(`评测调用预算已用尽（上限 ${budget.limit} 次）`, 429, { timing: { ...timing } });
    }
    recordProviderCall(kind);
    try {
      const response = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: request.messages.map(toWire),
          tools: request.tools.length
            ? request.tools.map((t) => ({
                type: "function",
                function: { name: t.name, description: t.description, parameters: t.parameters },
              }))
            : undefined,
          ...(request.json ? {response_format:{type:"json_object"}} : {}),
          stream: true,
          stream_options: { include_usage: true },
          max_tokens: Number(process.env.LEMO_AI_MAX_OUTPUT_TOKENS ?? 2048),
          ...extraBody(model),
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

  const readUsage = (usage: UsageShape | undefined) => {
    if (!usage) return null;
    const parsed = opts.parseCacheUsage ? cacheUsageOf(usage) : null;
    if (parsed) recordCacheUsage(parsed.hit, parsed.miss);
    return {
      input: usage.prompt_tokens ?? 0,
      output: usage.completion_tokens ?? 0,
      ...(parsed ? { cacheHit: parsed.hit, cacheMiss: parsed.miss } : {}),
    };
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
      throw new ProviderError(messages.rateLimited, 429, { ...meta, timing: { ...timing } });
    }
    if (!res.ok || !res.body) {
      const meta = await readErrorMeta(res);
      timing.stage = "http_error";
      timing.errorKind = "http_error";
      timing.endedMs = elapsed();
      throw new ProviderError(messages.httpError(res.status), res.status, { ...meta, timing: { ...timing } });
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
        if (signal.aborted) throw abortError(messages.aborted, 504);
        timing.stage = "stream_interrupted";
        timing.errorKind = "stream_error";
        timing.endedMs = elapsed();
        throw new ProviderError(messages.streamInterrupted, 502, { timing: { ...timing } });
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
        let j: ChunkShape;
        try {
          j = JSON.parse(payload) as ChunkShape;
        } catch {
          continue;
        }
        const usage = readUsage(j.usage);
        if (usage) {
          yield {
            kind: "usage",
            input: usage.input,
            output: usage.output,
            ...(usage.cacheHit !== undefined ? { cacheHit: usage.cacheHit, cacheMiss: usage.cacheMiss } : {}),
          };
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
    if (!sawData) throw streamEndError("empty_stream", messages.emptyStream);
    if (!sawDone) throw streamEndError("premature_eof", messages.prematureEof);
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
    if (signal.aborted) throw abortError(messages.aborted, 504);
    timing.stage = "stream_interrupted";
    timing.errorKind = "stream_error";
    timing.endedMs = elapsed();
    throw new ProviderError(messages.transportInterrupted, 502, { timing: { ...timing } });
  } finally {
    reader?.releaseLock();
  }
}
