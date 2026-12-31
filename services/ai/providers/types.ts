/** Agent 供应商适配器契约：厂商差异（流式格式/工具调用/思考参数）关在适配器内。 */
export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** 服务端重新编码的本轮 JPEG，不进历史。 */
  image?: string;
  toolCallId?: string;
  toolCalls?: { id: string; name: string; arguments: string }[];
};

export type ToolDef = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AgentRequest = { messages: ChatMessage[]; tools: ToolDef[]; json?: boolean };

export type ProviderTimingStage =
  | "done"
  | "headers_timeout"
  | "sse_timeout"
  | "text_timeout"
  | "stream_interrupted"
  | "empty_stream"
  | "premature_eof"
  | "http_error"
  | "cancelled";

/** 供应商请求分阶段耗时（脱敏；不保存请求头、提示词或响应正文）。 */
export type ProviderTiming = {
  stage: ProviderTimingStage;
  httpStatus: number | null;
  requestStartedAt: string;
  headersMs: number | null;
  firstSseDataMs: number | null;
  firstTextMs: number | null;
  /** 异常结束耗时（成功时与 doneMs 相同） */
  endedMs: number | null;
  doneMs: number | null;
  aborted: boolean;
  errorKind: "timeout" | "cancelled" | "http_error" | "stream_error" | null;
};

export type ProviderEvent =
  | { kind: "text"; text: string }
  | { kind: "tool"; id: string; name: string; args: string }
  /**
   * usage：缓存命中/未命中 token 为**可选**字段（2026-12-15，DeepSeek 迁移）。
   * 供应商未返回缓存字段时不出现，编排器与 SSE 契约不受影响（只用于观测与费用口径）。
   */
  | { kind: "usage"; input: number; output: number; cacheHit?: number; cacheMiss?: number }
  | { kind: "timing"; timing: ProviderTiming }
  | { kind: "finish" };

export interface AgentProvider {
  complete(request: AgentRequest, signal: AbortSignal): AsyncGenerator<ProviderEvent>;
}

/** 一轮/整段对话的用量完整性（V3.1.3 三次复审）：complete=每一轮都拿到 usage；
 *  partial=拿到过但至少一轮没拿到（失败或正常结束却没 usage）；unknown=一次都没拿到。 */
export type UsageState = "complete" | "partial" | "unknown";

/** 编排器对前端 SSE 的事件面（与 /api/agent/chat 协议一一对应） */
export type AgentEvent =
  | { type: "text_delta"; text: string }
  | { type: "tool_start"; name: string; args?: string }
  | { type: "tool_result"; name: string; result: unknown }
  /** state 表示用量完整性：unknown 不能当成真实 0 消耗 */
  | { type: "usage"; input: number; output: number; state: UsageState }
  | { type: "done" }
  | {
      type: "error";
      message: string;
      /** 供应商 HTTP 状态（脱敏元数据，仅用于限流/停止判定） */
      providerStatus?: number;
      /** 供应商业务错误码（只保留短码，不保留响应原文） */
      providerCode?: string | null;
      /** 供应商错误类型（如 rate_limit / invalid_request，只保留短码） */
      providerType?: string | null;
      /** Retry-After 折算毫秒；供应商没返回则为 null */
      retryAfterMs?: number | null;
    }
  | { type: "provider_timing"; timing: ProviderTiming }
  /**
   * 内部诊断事件（2026-12-15）：确定性适配结论取代了模型本轮前置正文。
   * **不映射到 SSE**——route 只把它写进日志/指标，客户端协议与事件集不变。
   * chars = 被丢弃的非空正文字符数（不含正文内容，避免入日志/落库）。
   */
  | { type: "text_suppressed"; reason: "deterministic_conclusion"; chars: number };

export class ProviderError extends Error {
  readonly providerCode: string | null;
  readonly providerType: string | null;
  readonly retryAfterMs: number | null;
  readonly timing: ProviderTiming | null;

  constructor(
    message: string,
    public status: number,
    meta: {
      providerCode?: string | null;
      providerType?: string | null;
      retryAfterMs?: number | null;
      timing?: ProviderTiming | null;
    } = {},
  ) {
    super(message);
    this.providerCode = meta.providerCode ?? null;
    this.providerType = meta.providerType ?? null;
    this.retryAfterMs =
      meta.retryAfterMs == null || !Number.isFinite(Number(meta.retryAfterMs)) ? null : Number(meta.retryAfterMs);
    this.timing = meta.timing ?? null;
  }
}
