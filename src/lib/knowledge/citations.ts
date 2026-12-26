import "server-only";

/**
 * 流式引用处理（P2-D / R4 / S2 / P2-E）。
 *
 * 为什么不"先发后删"：模型可能输出 `[S9]`，而本轮只有 3 条证据。若先原样推给用户、
 * 结束后再改，用户已经看到虚构引用。因此这里在**推流前**逐字处理：
 * - 只保留本轮真实存在的规范编号；非法编号替换为中性文本；
 * - 编号长度不设上限（`[S1234567]` 也是非法引用）；
 * - 嵌套方括号里的引用同样处理（`[[S9]]` 中的 `[S9]` 会被替换）；
 * - 跨 chunk 用显式状态机拼接（`[` / `S` / `1]` 任意切分）；
 * - **超长未闭合候选只吞掉候选自身**：超过上限立即替换并只继续吞数字/闭合方括号，
 *   遇到普通正文立刻恢复输出，不丢任意长度的后续文本；
 * - 普通方括号文本（`[注]`、`[S[1]]`、`[123]`）原样保留。
 *
 * 调用顺序：本过滤器必须作用在**风格清洗之后**，否则颜文字/emoji 被删除后重新拼出的
 * `[S9]`（例如 `[S(・ω・)9]`）会绕过过滤。路由里先过 styler，再过本过滤器；
 * 最终推送与落库使用同一份输出。
 */

/** 未闭合候选引用的最大缓冲长度（字符）。超出即视为非法引用并替换。 */
export const MAX_PENDING_CHARS = 24;

/** 替换文案：中性、不承诺来源。 */
const INVALID_MARKER_TEXT = "（来源略）";

export type CitationFilter = {
  push(delta: string): string;
  flush(): string;
  allow(number: number): void;
  used(): number[];
};

/**
 * 只接受服务端生成的规范编号（无前导零、安全整数、且在最终注入集合里）。
 * `[S0000001]` 这样的 7 位变体虽然数值等于 1，但不是本轮注入的编号，按非法处理。
 */
function isAllowed(digits: string, valid: Set<number>): boolean {
  if (!/^[1-9]\d*$/.test(digits)) return false;
  const number = Number(digits);
  return Number.isSafeInteger(number) && String(number) === digits && valid.has(number);
}

type ParseState = "normal" | "bracket" | "s" | "digits" | "overflow";

export function createCitationFilter(validMarkers: number[]): CitationFilter {
  const valid = new Set(validMarkers);
  const seen = new Set<number>();
  let state: ParseState = "normal";
  let buffer = "";

  function reset() {
    state = "normal";
    buffer = "";
  }

  /** 数字状态结束：有闭合方括号则判定，否则（被普通正文打断）按普通文本吐出。 */
  function finishDigits(close: boolean, out: string[]): string {
    const digits = buffer.slice(2);
    const marker = `[S${digits}]`;
    if (close) {
      if (isAllowed(digits, valid)) {
        seen.add(Number(digits));
        out.push(marker);
      } else {
        out.push(INVALID_MARKER_TEXT);
      }
    } else {
      // 没有闭合方括号的 `[S123` 不是完整引用：保留原文，交给后续正文。
      out.push(buffer);
    }
    reset();
    return "";
  }

  function push(delta: string): string {
    const out: string[] = [];
    for (const ch of delta) {
      if (state === "overflow") {
        // 候选已被替换：只吞它自己的数字尾巴和闭合方括号；普通正文立即恢复。
        if (ch >= "0" && ch <= "9") continue;
        if (ch === "]") {
          reset();
          continue;
        }
        reset();
      }

      if (state === "normal") {
        if (ch === "[") {
          state = "bracket";
          buffer = "[";
        } else {
          out.push(ch);
        }
        continue;
      }

      if (state === "bracket") {
        if (ch === "S") {
          state = "s";
          buffer = "[S";
        } else if (ch === "[") {
          // `[[S9]]`：先吐出外层第一个 `[`，把当前 `[` 当作新候选起点。
          out.push("[");
          buffer = "[";
        } else {
          out.push(buffer + ch);
          reset();
        }
        continue;
      }

      if (state === "s") {
        if (ch >= "0" && ch <= "9") {
          state = "digits";
          buffer += ch;
        } else if (ch === "]") {
          out.push("[S]");
          reset();
        } else if (ch === "[") {
          out.push(buffer);
          state = "bracket";
          buffer = "[";
        } else {
          out.push(buffer + ch);
          reset();
        }
        continue;
      }

      // digits
      if (ch >= "0" && ch <= "9") {
        buffer += ch;
        if (buffer.length > MAX_PENDING_CHARS) {
          out.push(INVALID_MARKER_TEXT);
          state = "overflow";
          buffer = "";
        }
        continue;
      }
      if (ch === "]") {
        finishDigits(true, out);
        continue;
      }
      // 候选被普通正文/新的方括号打断：先把候选原文吐出，再处理当前字符。
      out.push(buffer);
      reset();
      if (ch === "[") {
        state = "bracket";
        buffer = "[";
      } else {
        out.push(ch);
      }
    }
    return out.join("");
  }

  return {
    push,
    flush() {
      if (state === "overflow") {
        reset();
        return "";
      }
      const rest = buffer;
      reset();
      return rest;
    },
    allow(number) { valid.add(number); },
    used() {
      return [...seen].sort((a, b) => a - b);
    },
  };
}

/** 流结束后的兜底检查：正文里是否残留非法编号（用于断言/告警）。 */
export function findInvalidMarkers(text: string, validMarkers: number[]): number[] {
  const valid = new Set(validMarkers);
  const bad: number[] = [];
  for (const match of text.matchAll(/\[S(\d+)\]/g)) {
    if (isAllowed(match[1], valid)) continue;
    const number = Number(match[1]);
    if (!bad.includes(number)) bad.push(number);
  }
  return bad;
}

/** 引用链路诊断计数（只记数量，不记原文/提示词/私人内容）。 */
export type CitationDiagnostics = {
  /** 最终实际注入的证据条数 */
  injected: number;
  /** Provider 原始输出里的引用标记出现次数（含非法） */
  raw: number;
  /** 风格清洗后、引用过滤前的引用标记出现次数 */
  styled: number;
  /** 过滤后实际保留的合法引用数（去重来源） */
  legal: number;
  /** 风格清洗后合法引用的出现次数（不去重；重复引用不丢） */
  legalOccurrences: number;
  /** 非法编号出现次数（前导零/超长/不在最终白名单） */
  invalid: number;
  /** 清洗/过滤链路中真正丢失的合法标记数 */
  dropped: number;
  /** 已注入但最终未被引用的证据数（去重来源） */
  unused: number;
  /** 实际发送 citations 事件的来源条数 */
  emittedSources: number;
  /** 是否发送了 citations 事件 */
  eventSent: boolean;
};

function markerMatches(text: string) {
  return [...String(text ?? "").matchAll(/\[S(\d+)\]/g)];
}

/** 与 citationFilter 的 isAllowed 同一规则：无前导零、安全整数、在最终白名单。 */
function canonicalMarkerNumber(digits: string, valid: Set<number>): number | null {
  const number = Number(digits);
  if (!Number.isSafeInteger(number) || String(number) !== digits) return null;
  return valid.has(number) ? number : null;
}

export function citationDiagnostics(input: {
  rawText: string;
  styledText: string;
  /** 最终输出（引用过滤后）。缺省时按 styled 推算，dropped 只统计清洗阶段。 */
  finalText?: string;
  validMarkers: number[];
  usedMarkers: number[];
  injectedCount: number;
  emittedSources: number;
}): CitationDiagnostics {
  const valid = new Set(input.validMarkers);
  const rawMatches = markerMatches(input.rawText);
  const styledMatches = markerMatches(input.styledText);
  const rawValid = rawMatches.filter((match) => canonicalMarkerNumber(match[1], valid) !== null).length;
  const styledValid = styledMatches.filter((match) => canonicalMarkerNumber(match[1], valid) !== null).length;
  const finalText = input.finalText ?? input.styledText;
  const finalMatches = markerMatches(finalText);
  const finalValid = finalMatches.filter((match) => canonicalMarkerNumber(match[1], valid) !== null).length;
  const rawInvalid = rawMatches.length - rawValid;
  const styledInvalid = styledMatches.length - styledValid;
  /* 非法出现次数按"原始 + 清洗后"两段实际观察计数；清洗移除的非法标记不因此整条拒绝。 */
  const invalid = rawInvalid + Math.max(0, styledInvalid - rawInvalid);
  /* 合法出现次数：以最终输出为准（过滤后只剩合法编号）。 */
  const legalOccurrences = finalValid;
  const legal = new Set(input.usedMarkers).size;
  const emittedSources = Math.max(0, input.emittedSources);
  /* 真实丢失：原始合法 → 清洗后合法 → 最终合法，三段非负差之和。 */
  const dropped =
    Math.max(0, rawValid - styledValid) + Math.max(0, styledValid - finalValid);
  const unused = Math.max(0, input.injectedCount - legal);
  return {
    injected: Math.max(0, input.injectedCount),
    raw: rawMatches.length,
    styled: styledMatches.length,
    legal,
    legalOccurrences,
    invalid,
    dropped,
    unused,
    emittedSources,
    eventSent: emittedSources > 0,
  };
}

