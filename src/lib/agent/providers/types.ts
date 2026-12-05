/** Agent 供应商适配器契约：厂商差异（流式格式/工具调用/思考参数）关在适配器内。 */
export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolCalls?: { id: string; name: string; arguments: string }[];
};

export type ToolDef = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AgentRequest = { messages: ChatMessage[]; tools: ToolDef[] };

export type ProviderEvent =
  | { kind: "text"; text: string }
  | { kind: "tool"; id: string; name: string; args: string }
  | { kind: "usage"; input: number; output: number }
  | { kind: "finish" };

export interface AgentProvider {
  complete(request: AgentRequest, signal: AbortSignal): AsyncGenerator<ProviderEvent>;
}

/** 编排器对前端 SSE 的事件面（与 /api/agent/chat 协议一一对应） */
export type AgentEvent =
  | { type: "text_delta"; text: string }
  | { type: "tool_start"; name: string }
  | { type: "tool_result"; name: string; result: unknown }
  /** known=false：provider 没给过 usage（部分/未知用量），不能当成真实 0 消耗 */
  | { type: "usage"; input: number; output: number; known: boolean }
  | { type: "done" }
  | { type: "error"; message: string };

export class ProviderError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}