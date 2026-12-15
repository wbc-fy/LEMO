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
 * 轮末 flush 本轮缓冲的正文（2026-12-15 所有者令）。
 * 只有"带工具定义的轮"才会缓冲；无工具轮在收到 text 时已逐字实时出流，这里不会重复输出。
 * 未命中确定性结论时必须调用本函数，保证用户可见内容与改造前等价。
 */
function* flushBufferedText(buffered: boolean, text: string): Generator<AgentEvent> {
  if (buffered && text) yield { type: "text_delta", text };
}

/**
 * 单 Agent 编排：模型只负责理解与调度，计算/查询由注册表纯函数执行。
 * 工具循环上限 MAX_TOOL_CALLS；到顶后不再向模型提供工具定义，逼其总结收尾。
 *
 * **前置正文缓冲与确定性结论（2026-12-15 所有者令）**：
 * - 本轮带工具定义（`tools.length > 0`）时，模型的 text 片段只进缓冲区，不立即出流——
 *   因为一旦 find_part_fits 返回结论，本轮正文就**不能进最终输出**（模型可能先说
 *   "这个装不上"或"我先查一下"，与确定性结论冲突；已发出的 text_delta 无法回撤）。
 * - 轮末判定：命中 `expectsPartFitClosure`（唯一工具 + 结论非空）→ 丢弃缓冲正文，只出结论，
 *   并用内部诊断事件 `text_suppressed` 记下丢弃的字符数（route 只写日志，**不新增 SSE 事件**）；
 *   未命中（普通工具轮 / 多工具轮 / unavailable / 无工具调用）→ 把缓冲全文一次性 flush。
 * - 无工具轮（首选轮没有工具定义、或工具次数到顶后的总结轮）**不缓冲**，保持逐字实时流式，
 *   不引入首字延迟；首字指标仍由 route 在 text_delta / tool_start 处记录（tool_start 照旧在
 *   工具执行前发出，flush 出的正文同样算首字）。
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
  allowPartFit?: boolean;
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

  const available = TOOL_REGISTRY.filter(tool => opts.allowPartFit !== false || tool.name !== PART_FIT_TOOL_NAME);
  for (let round = 0; round <= MAX_TOOL_CALLS + 1; round++) {
    const tools = calls < MAX_TOOL_CALLS ? available.map(({ name, description, parameters }) => ({ name, description, parameters })) : [];
    /* 带工具定义 → 正文先缓冲（可能被确定性结论取代）；无工具轮 → 保持逐字实时流式。 */
    const buffered = tools.length > 0;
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
          /* 缓冲轮：本轮正文要等"是否命中确定性结论"判定后才决定去留，先不出流。 */
          if (!buffered) yield { type: "text_delta", text: ev.text };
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
      /* 失败轮不存在"确定性结论取代正文"：缓冲正文先交出去（与改造前边流边出的顺序一致）。
         首轮失败下面会抛错，收尾轮失败则接模板收尾；两条路径都不能因缓冲而丢字。 */
      yield* flushBufferedText(buffered, text);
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
      /* 本轮没有工具调用：模型直接回答，缓冲正文原样 flush 后收尾。 */
      yield* flushBufferedText(buffered, text);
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
      // 即使供应商返回未声明的适配调用，也不执行、不触发确定性收尾。
      if (p.name === PART_FIT_TOOL_NAME && opts.allowPartFit === false) {
        msgs.push({ role: "tool", toolCallId: p.id, content: JSON.stringify({ error: "投稿与审核不使用适配查询，请按公开规则和权限分别回答。" }) });
        continue;
      }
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
      /* 结论已确定：模型本轮正文（"我先查一下"/"这个可能装不上"…）与结论冲突，**整段丢弃**，
         用户最终可见文本只有确定性结论。丢弃非空正文时上抛内部诊断事件，供 route 记日志
         （不加面向用户的 SSE 事件：客户端不认识新事件）。 */
      const suppressedChars = buffered ? text.trim().length : 0;
      if (suppressedChars > 0) {
        yield { type: "text_suppressed", reason: "deterministic_conclusion", chars: suppressedChars };
      }
      yield { type: "text_delta", text: closure };
      yield { type: "usage", input, output, state: usageStateOf() };
      yield { type: "done" };
      return;
    }
    /* 未闭包（多工具轮 / unavailable / 普通工具轮）：本轮缓冲正文照原样 flush，
       然后进入下一轮；用户可见内容与改造前等价，只是出流时机推到工具执行之后。 */
    yield* flushBufferedText(buffered, text);
  }
  yield { type: "usage", input, output, state: usageStateOf() };
  yield { type: "done" };
}