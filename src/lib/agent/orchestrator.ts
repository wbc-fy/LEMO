import "server-only";

import { findTool, TOOL_REGISTRY } from "./registry";
import { PART_FIT_TOOL_NAME } from "./tools/partfit";
import { ProviderError, type AgentEvent, type AgentProvider, type ChatMessage, type ProviderTiming, type UsageState } from "./providers/types";

const MAX_TOOL_CALLS = Number(process.env.LEMO_AI_MAX_TOOL_CALLS ?? 3);
/** 第二轮起的轮内上限：免费档排队时不让模型空等吃满全局 60s，到点走确定性兜底 */
const FOLLOWUP_ROUND_TIMEOUT_MS = 15_000;

/**
 * 明确适配查询的确定性收尾（2026-12-15 所有者令）：工具成功返回 `conclusion` 时
 * **直接输出结论、跳过第二轮模型**，模型不得修改/升级/省略核心结论。
 * 仅当工具名是 find_part_fits 且结论非空才成立；其他工具、unavailable 仍走原逻辑。
 */
function expectsPartFitClosure(name: string, result: unknown): string | null {
  if (name !== PART_FIT_TOOL_NAME) return null;
  const row = result as Record<string, unknown> | null;
  if (!row || typeof row !== "object" || "error" in row) return null;
  const conclusion = row.conclusion;
  return typeof conclusion === "string" && conclusion.trim() ? conclusion.trim() : null;
}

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
    } else if (name === "find_part_fits") {
      /* 只读适配查询也走确定性收尾：模型连接断了也要把查到的公开结果给用户。
         只列四态与标题，不重排/不推断；unverified 的措辞与工具 disclaimer 同口径。 */
      const status = String(r.status ?? "");
      if (status === "ok") {
        const items = Array.isArray(r.items) ? r.items.slice(0, 5) : [];
        for (const item of items) {
          const row = item as Record<string, unknown>;
          const mark = row.fitStatus === "unverified" ? "（未确认，不得当作兼容）" : "";
          lines.push(`适配：${String(row.partTitle ?? "")} ↔ ${String(row.kitName ?? "")}（${String(row.fitStatus ?? "")}）${mark}`);
        }
        if (Array.isArray(r.items) && r.items.length > items.length) lines.push(`（共 ${r.items.length} 条，先列前 ${items.length} 条）`);
      } else if (status === "ambiguous") {
        const choices = Array.isArray(r.choices) ? r.choices.slice(0, 8).map((choice) => String((choice as Record<string, unknown>).label ?? "")) : [];
        lines.push(`适配查询：命中多个候选，需要确认是哪一个：${choices.join(" / ")}`);
      } else if (status === "empty") {
        lines.push("适配查询：站内没有查到匹配的已发布适配记录（没有记录不等于不适配）");
      } else {
        lines.push("适配查询：数据暂不可用，请稍后重试（不要据此判断兼容或不兼容）");
      }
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

  for (let round = 0; round <= MAX_TOOL_CALLS + 1; round++) {
    const tools = calls < MAX_TOOL_CALLS ? TOOL_REGISTRY.map(({ name, description, parameters }) => ({ name, description, parameters })) : [];
    let text = "";
    const pending: { id: string; name: string; args: string }[] = [];
    const roundSignal = calls === 0 ? opts.signal : AbortSignal.any([opts.signal, AbortSignal.timeout(FOLLOWUP_ROUND_TIMEOUT_MS)]);
    let streamFailed = false;
    let roundUsage = false;
    let roundCompleted = false;
    calledRounds += 1;
    try {
      for await (const ev of opts.provider.complete({ messages: msgs, tools }, roundSignal)) {
        if (ev.kind === "text") {
          text += ev.text;
          yield { type: "text_delta", text: ev.text };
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
      if (calls === 0) {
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
      content: text,
      toolCalls: pending.map((p) => ({ id: p.id, name: p.name, arguments: p.args })),
    });
    /* 只有本轮唯一一个工具调用才据此直接收尾：多工具轮里其余结果仍需模型/模板收尾，不能丢。 */
    let closure: string | null = null;
    for (const p of pending) {
      if (calls >= MAX_TOOL_CALLS) {
        msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify({ error: "工具调用次数已达上限" }) });
        continue;
      }
      calls += 1;
      yield { type: "tool_start", name: p.name, args: p.args };
      const tool = findTool(p.name);
      let result: unknown;
      if (!tool) {
        result = { error: "未登记的工具" };
      } else {
        try {
          /* 工具可以是异步的（适配查询要访问 PocketBase）；同步工具照常 await 立即返回。
             reject 与 throw 同路径：统一收敛成 { error }，不让工具异常打断 SSE。 */
          result = await tool.run(JSON.parse(p.args || "{}"));
        } catch (e) {
          result = { error: e instanceof Error ? e.message : "参数校验失败" };
        }
      }
      yield { type: "tool_result", name: p.name, result };
      results.push({ name: p.name, result });
      msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify(result) });
      if (pending.length === 1) closure = expectsPartFitClosure(p.name, result);
    }
    if (closure) {
      /* 已发出的 text_delta 不能回撤：模型本轮若已经说了正文，就在其后加分隔再给确定性结论。 */
      const prefix = text.trim() ? "以下为站内记录结论：\n" : "";
      yield { type: "text_delta", text: prefix + closure };
      yield { type: "usage", input, output, state: usageStateOf() };
      yield { type: "done" };
      return;
    }
  }
  yield { type: "usage", input, output, state: usageStateOf() };
  yield { type: "done" };
}