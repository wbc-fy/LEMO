import "server-only";

import { findTool, TOOL_REGISTRY } from "./registry";
import type { AgentEvent, AgentProvider, ChatMessage } from "./providers/types";

const MAX_TOOL_CALLS = Number(process.env.LEMO_AI_MAX_TOOL_CALLS ?? 3);
/** 第二轮起的轮内上限：免费档排队时不让模型空等吃满全局 60s，到点走确定性兜底 */
const FOLLOWUP_ROUND_TIMEOUT_MS = 15_000;

/** 模型连接不稳但工具已算出结果时的确定性收尾（方案「免费模型也要稳定可验证工具结果」） */
function summarizeResults(results: { name: string; result: unknown }[]): string {
  const lines: string[] = [];
  for (const { name, result } of results) {
    const r = result as Record<string, unknown> | null;
    if (!r || "error" in r) continue;
    if (name === "calculate_scale") {
      const mm = Math.round(Number(r.modelLengthMm) * 10) / 10;
      lines.push(`比例换算：${mm} mm（约 ${Math.round(mm) / 10} 厘米）`);
    } else if (name === "calculate_paint_ratio") {
      lines.push(`稀释计算：稀释剂 ${Math.round(Number(r.thinnerMl) * 10) / 10} ml，混合后 ${Math.round(Number(r.totalMl) * 10) / 10} ml`);
    } else if (name === "convert_color") {
      const rgb = r.rgb as { r: number; g: number; b: number };
      const hsl = r.hsl as { h: number; s: number; l: number };
      lines.push(`颜色转换：${r.hex} = RGB(${rgb.r}, ${rgb.g}, ${rgb.b}) / HSL(${hsl.h}°, ${hsl.s}%, ${hsl.l}%)`);
    }
  }
  if (lines.length === 0) return "";
  return `模型连接不稳，先把工具算出的结果给你：\n${lines.join("\n")}\n（以上为工具直接计算结果，可重试让小乐补充说明。）`;
}

/**
 * 单 Agent 编排：模型只负责理解与调度，计算/查询由注册表纯函数执行。
 * 工具循环上限 MAX_TOOL_CALLS；到顶后不再向模型提供工具定义，逼其总结收尾。
 *
 * 用量语义（V3.1.3 复审）：编排器如实反映 provider 是否给过 usage——
 * - 完整：所有轮都收到 usage → known=true，input/output 为累计值；
 * - 部分：有的轮收到、后续轮失败 → known=true，保留**异常前已累计**的 token；
 * - 未知：provider 正常结束但从未给 usage → known=false（不是 0 消耗）；
 * - 真实零消耗：provider 在产生任何事件之前就失败（模型未开始执行）→ known=true 且 0/0。
 * 任何异常路径都会先 yield 一次 usage 再抛出/收尾，避免丢已取得的 token。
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
  /* 是否收到过 provider 的 usage；是否收到过 provider 的任何事件（判断"模型是否真的开始执行"） */
  let usageSeen = false;
  let providerStarted = false;
  const results: { name: string; result: unknown }[] = [];

  for (let round = 0; round <= MAX_TOOL_CALLS + 1; round++) {
    const tools = calls < MAX_TOOL_CALLS ? TOOL_REGISTRY.map(({ name, description, parameters }) => ({ name, description, parameters })) : [];
    let text = "";
    const pending: { id: string; name: string; args: string }[] = [];
    const roundSignal = calls === 0 ? opts.signal : AbortSignal.any([opts.signal, AbortSignal.timeout(FOLLOWUP_ROUND_TIMEOUT_MS)]);
    let streamFailed = false;
    try {
      for await (const ev of opts.provider.complete({ messages: msgs, tools }, roundSignal)) {
        providerStarted = true;
        if (ev.kind === "text") {
          text += ev.text;
          yield { type: "text_delta", text: ev.text };
        } else if (ev.kind === "tool") {
          pending.push(ev);
        } else if (ev.kind === "usage") {
          usageSeen = true;
          input += ev.input;
          output += ev.output;
        }
      }
    } catch (e) {
      // 首轮失败 = 诚实报错；但先把已取得的用量交出去（可能是 0，也可能是异常前收到的部分）
      if (calls === 0) {
        yield { type: "usage", input, output, known: usageSeen || !providerStarted };
        throw e;
      }
      // 已有工具结果时降级为确定性收尾，不让用户空等
      streamFailed = true;
    }
    if (streamFailed) {
      const summary = summarizeResults(results);
      if (summary) yield { type: "text_delta", text: summary };
      yield { type: "usage", input, output, known: usageSeen || !providerStarted };
      yield { type: "done" };
      return;
    }
    if (pending.length === 0) {
      yield { type: "usage", input, output, known: usageSeen };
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
      results.push({ name: p.name, result });
      msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify(result) });
    }
  }
  yield { type: "usage", input, output, known: usageSeen };
  yield { type: "done" };
}