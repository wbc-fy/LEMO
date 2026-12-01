import "server-only";

import { findTool, TOOL_REGISTRY } from "./registry";
import type { AgentEvent, AgentProvider, ChatMessage } from "./providers/types";

const MAX_TOOL_CALLS = Number(process.env.LEMO_AI_MAX_TOOL_CALLS ?? 3);

/**
 * 单 Agent 编排：模型只负责理解与调度，计算/查询由注册表纯函数执行。
 * 工具循环上限 MAX_TOOL_CALLS；到顶后不再向模型提供工具定义，逼其总结收尾。
 */
export async function* runAgent(opts: {
  messages: ChatMessage[];
  provider: AgentProvider;
  signal: AbortSignal;
}): AsyncGenerator<AgentEvent> {
  const msgs = [...opts.messages];
  let calls = 0;
  let input = 0;
  let output = 0;

  for (let round = 0; round <= MAX_TOOL_CALLS + 1; round++) {
    const tools = calls < MAX_TOOL_CALLS ? TOOL_REGISTRY.map(({ name, description, parameters }) => ({ name, description, parameters })) : [];
    let text = "";
    const pending: { id: string; name: string; args: string }[] = [];
    for await (const ev of opts.provider.complete({ messages: msgs, tools }, opts.signal)) {
      if (ev.kind === "text") {
        text += ev.text;
        yield { type: "text_delta", text: ev.text };
      } else if (ev.kind === "tool") {
        pending.push(ev);
      } else if (ev.kind === "usage") {
        input += ev.input;
        output += ev.output;
      }
    }
    if (pending.length === 0) {
      yield { type: "usage", input, output };
      yield { type: "done" };
      return;
    }
    msgs.push({
      role: "assistant",
      content: text,
      toolCalls: pending.map((p) => ({ id: p.id, name: p.name, arguments: p.args })),
    });
    for (const p of pending) {
      if (calls >= MAX_TOOL_CALLS) {
        msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify({ error: "工具调用次数已达上限" }) });
        continue;
      }
      calls += 1;
      yield { type: "tool_start", name: p.name };
      const tool = findTool(p.name);
      let result: unknown;
      if (!tool) {
        result = { error: "未登记的工具" };
      } else {
        try {
          result = tool.run(JSON.parse(p.args || "{}"));
        } catch (e) {
          result = { error: e instanceof Error ? e.message : "参数校验失败" };
        }
      }
      yield { type: "tool_result", name: p.name, result };
      msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify(result) });
    }
  }
  yield { type: "usage", input, output };
  yield { type: "done" };
}