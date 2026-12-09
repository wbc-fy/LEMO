import "server-only";

/**
 * 流式引用处理（P2-D / R4 / S2）。
 *
 * 为什么不能"先发后删"：模型可能输出 `[S9]`，而本轮只有 3 条证据。若先原样推给用户、
 * 结束后再改，用户已经看到虚构引用。因此这里在**推流前**逐段处理：
 * - 只保留本轮真实存在的编号；非法编号替换为中性文本；
 * - 编号长度不设上限（`[S1234567]` 也是非法引用，必须替换，不能因为正则上限漏掉）；
 * - 嵌套方括号里的引用同样处理（`[[S9]]` 中的 `[S9]` 会被替换）；
 * - 编号可能被 chunk 边界切开（`[S` + `3]`），需跨 chunk 缓冲未闭合的引用片段；
 * - **缓冲长度有上限**：超过上限即按非法引用替换，并吞掉后续数字，避免无限缓冲；
 * - 普通方括号文本（`[注]`、`[S[1]]`、`[123]`）原样保留。
 *
 * 调用顺序很重要：本过滤器必须作用在**风格清洗之后**，否则颜文字/emoji 被删除后
 * 重新拼出的 `[S9]`（例如 `[S(・ω・)9]`）会绕过过滤。路由里先过 styler，再过本过滤器，
 * 最终推送与落库使用同一份输出。
 */

/** 未闭合候选引用的最大缓冲长度（字符）。超出即视为非法引用并替换。 */
export const MAX_PENDING_CHARS = 24;

/** 替换文案：中性、不承诺来源。 */
const INVALID_MARKER_TEXT = "（来源略）";

export type CitationFilter = {
  push(delta: string): string;
  flush(): string;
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

export function createCitationFilter(validMarkers: number[]): CitationFilter {
  const valid = new Set(validMarkers);
  const seen = new Set<number>();
  let pending = "";
  /** 超长候选已被替换：吞掉后续数字与闭合方括号，避免残留引用片段。 */
  let discarding = false;

  function replaceComplete(marker: string, digits: string): string {
    if (isAllowed(digits, valid)) {
      seen.add(Number(digits));
      return marker;
    }
    return INVALID_MARKER_TEXT;
  }

  function processChunk(text: string): string {
    let out = "";
    let index = 0;

    // 上一个 chunk 已把超长候选替换掉：这里只等待它的闭合方括号。
    if (discarding) {
      const close = text.indexOf("]");
      if (close === -1) return "";
      discarding = false;
      index = close + 1;
    }

    // 完整的引用候选：数字长度不设上限，嵌套方括号里的候选同样会被匹配。
    const marker = /\[S(\d+)\]/g;
    marker.lastIndex = index;
    let match: RegExpExecArray | null;
    while ((match = marker.exec(text))) {
      out += text.slice(index, match.index);
      out += replaceComplete(match[0], match[1]);
      index = marker.lastIndex;
    }

    const rest = text.slice(index);
    const open = rest.lastIndexOf("[");
    if (open !== -1) {
      const candidate = rest.slice(open);
      // 只有可能长成引用的片段才值得等下一个 chunk：`[`、`[S`、`[S12`。
      if (/^\[(?:S\d*)?$/.test(candidate)) {
        out += rest.slice(0, open);
        if (candidate.length > MAX_PENDING_CHARS) {
          // 数字太长，不可能是本轮证据；立即替换，并吞掉后续内容直到 `]`。
          out += INVALID_MARKER_TEXT;
          discarding = true;
          return out;
        }
        pending = candidate;
        return out;
      }
    }

    out += rest;
    return out;
  }

  return {
    push(delta) {
      const text = pending + delta;
      pending = "";
      return processChunk(text);
    },
    flush() {
      const rest = pending;
      pending = "";
      discarding = false;
      return rest;
    },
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
