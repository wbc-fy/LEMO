import "server-only";

import { findTool, TOOL_REGISTRY, type RegisteredTool } from "./registry";
import { ProviderError, type AgentEvent, type AgentProvider, type ChatMessage, type ProviderTiming, type UsageState } from "./providers/types";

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
 * 用量完整性（V3.1.3 三次复审，三态）：
 * - complete：每一轮 provider 调用都拿到了 usage（且至少跑过一轮）；
 * - partial：拿到过 usage，但至少一轮没拿到（该轮异常，或正常结束却没给 usage）；
 * - unknown：一次 usage 都没拿到——**包括"provider 没产生任何事件就抛错"**，
 *   不能据此认定模型没执行、也不能当成 0 消耗。
 * 只有"调用模型前就明确失败"（如 provider 缺失/未就绪）才认定为 complete 0/0。
 * 任何异常路径都先 yield usage 再抛出，异常前已累计的 token 不丢。
 */
export async function* runAgent(opts: {
  messages: ChatMessage[];
  provider: AgentProvider;
  publicTools?: RegisteredTool[];
  signal: AbortSignal;
}): AsyncGenerator<AgentEvent> {
  const msgs = [...opts.messages];
  let calls = 0;
  let input = 0;
  let output = 0;
  let usageSeen = false;
  /* 每轮 provider 调用的"完整性"：正常结束且拿到 usage 的轮数 / 实际调用轮数 / 是否出过错 */
  let completeRounds = 0;
  let calledRounds = 0;
  let failed = false;
  const results: { name: string; result: unknown }[] = [];
  /* T2：已上抛过的 timing 指纹，避免"provider 先 yield 再抛"时重复记录。 */
  const emittedTimings = new Set<string>();
  const timingKey = (timing: ProviderTiming) => JSON.stringify(timing);

  const usageStateOf = (): UsageState => {
    if (!usageSeen) return "unknown";
    if (failed || completeRounds < calledRounds) return "partial";
    return "complete";
  };

  /* 明确在调用模型前失败：provider 不可用 → 真实零消耗（complete 0/0） */
  if (!opts.provider || typeof opts.provider.complete !== "function") {
    yield { type: "usage", input: 0, output: 0, state: "complete" };
    throw new Error("模型通道未就绪");
  }

  const registry = [...TOOL_REGISTRY, ...(opts.publicTools ?? [])];
  for (let round = 0; round <= MAX_TOOL_CALLS + 1; round++) {
    const remaining = MAX_TOOL_CALLS - calls;
    const available = registry.filter(t => t.available?.(remaining) ?? true);
    const tools = remaining > 0 ? available.map(({ name, description, parameters }) => ({ name, description, parameters })) : [];
    if (opts.publicTools && remaining <= 0) {
      msgs.push({role:"system",content:"查询结束。只用本轮已返回的带编号事实回答。无可靠证据就直接说明，请勿再调用或模拟工具。"});
    }
    let text = "";
    const pending: { id: string; name: string; args: string }[] = [];
    // 档案比对需要生成多项引用，沿用请求总时限，避免已输出正文仍被计算工具的 15 秒上限截断。
    const catalogRound = results.some(r => r.name === "compare_models" || r.name === "search_models");
    const roundSignal = calls === 0 || catalogRound ? opts.signal : AbortSignal.any([opts.signal, AbortSignal.timeout(FOLLOWUP_ROUND_TIMEOUT_MS)]);
    let streamFailed = false;
    let roundUsage = false;
    let roundCompleted = false;
    calledRounds += 1;
    try {
      for await (const ev of opts.provider.complete({ messages: msgs, tools }, roundSignal)) {
        if (ev.kind === "text") {
          text += ev.text;
          // 工具调用的前言可能带有未核对的候选和内部协议，等这一轮结束后再发最终正文。
          if (!opts.publicTools) yield { type: "text_delta", text: ev.text };
        } else if (ev.kind === "tool") {
          pending.push(ev);
        } else if (ev.kind === "usage") {
          roundUsage = true;
          usageSeen = true;
          input += ev.input;
          output += ev.output;
        } else if (ev.kind === "timing") {
          emittedTimings.add(timingKey(ev.timing));
          yield { type: "provider_timing", timing: ev.timing };
        }
      }
      if (opts.publicTools && !pending.length) {
        if (/<[^>]{0,30}DSML|<tool_call/i.test(text)) throw new ProviderError("小乐没有完成本轮查询，请重试",502);
        yield { type: "text_delta", text };
      }
      roundCompleted = true;
      if (roundUsage) completeRounds += 1;
    } catch (e) {
      failed = true;
      if (roundUsage) completeRounds += 1; // 本轮拿到过 usage：算"部分完整"
      /* T2：异常自带的分阶段耗时不能因为"降级收尾"被吞掉；
         若 provider 已先 yield 过同一 timing，则不重复上抛。 */
      const errorTiming = e instanceof ProviderError ? e.timing : null;
      if (errorTiming && !emittedTimings.has(timingKey(errorTiming))) {
        emittedTimings.add(timingKey(errorTiming));
        yield { type: "provider_timing", timing: errorTiming };
      }
      // 首轮失败 = 诚实报错；但先把已取得的用量交出去
      if (calls === 0 || opts.publicTools?.some(t => results.some(r => t.name === r.name))) {
        yield { type: "usage", input, output, state: usageStateOf() };
        throw e;
      }
      // 已有工具结果时降级为确定性收尾，不让用户空等
      streamFailed = true;
    }
    if (streamFailed) {
      const summary = summarizeResults(results);
      if (summary) yield { type: "text_delta", text: summary };
      yield { type: "usage", input, output, state: usageStateOf() };
      yield { type: "done" };
      return;
    }
    if (pending.length === 0) {
      yield { type: "usage", input, output, state: usageStateOf() };
      yield { type: "done" };
      return;
    }
    msgs.push({
      role: "assistant",
      content: opts.publicTools ? "" : text,
      toolCalls: pending.map((p) => ({ id: p.id, name: p.name, arguments: p.args })),
    });
    for (const p of pending) {
      if (calls >= MAX_TOOL_CALLS) {
        msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify({ error: "工具调用次数已达上限" }) });
        continue;
      }
      calls += 1;
      yield { type: "tool_start", name: p.name };
      const tool = findTool(p.name) ?? available.find(t => t.name === p.name);
      let result: unknown;
      if (!tool) {
        result = { error: "未登记的工具" };
      } else {
        try {
          result = await tool.run(JSON.parse(p.args || "{}"));
        } catch (e) {
          result = { error: e instanceof Error ? e.message : "参数校验失败" };
        }
      }
      yield { type: "tool_result", name: p.name, result };
      results.push({ name: p.name, result });
      msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify(result) });
    }
  }
  yield { type: "usage", input, output, state: usageStateOf() };
  yield { type: "done" };
}