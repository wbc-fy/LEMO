import "server-only";

/**
 * 流式引用处理（P2-D / R4）。
 *
 * 为什么不能"先发后删"：模型可能输出 `[S9]`，而本轮只有 3 条证据。若先原样推给用户、
 * 结束后再改，用户已经看到虚构引用。因此这里在**推流前**逐段处理：
 * - 只保留本轮真实存在的编号；非法编号替换为中性文本；
 * - 编号可能被 chunk 边界切开（`[S` + `3]`），需跨 chunk 缓冲未闭合的方括号片段；
 * - 数字长度任意（`[S123]` 不会被截成 `[S12]`+`3]`）；
 * - 嵌套方括号（`[S[1]]`）按普通文本处理，不会误判成引用；
 * - **缓冲长度有上限**：超过上限即把缓冲当普通文本吐出，避免长时间不推送阻塞正文。
 */

/** 未闭合候选引用的最大缓冲长度（字符）。超出即放弃等待，按普通文本处理。 */
export const MAX_PENDING_CHARS = 16;

const MARKER = /\[S(\d{1,6})\]/g;

export type CitationFilter = {
  push(delta: string): string;
  flush(): string;
  used(): number[];
};

export function createCitationFilter(validMarkers: number[]): CitationFilter {
  const valid = new Set(validMarkers);
  const seen = new Set<number>();
  let pending = "";

  function resolveOpen(text: string): string {
    // 处理一个已闭合的候选片段 "[...]"
    const match = /^\[S(\d{1,6})\]$/.exec(text);
    if (!match) return text; // 非引用形态（含嵌套方括号）按原文输出
    const number = Number(match[1]);
    if (valid.has(number)) {
      seen.add(number);
      return text;
    }
    return "（来源略）";
  }

  function processChunk(text: string): string {
    let out = "";
    let index = 0;
    while (index < text.length) {
      const ch = text[index];
      if (ch !== "[") {
        out += ch;
        index += 1;
        continue;
      }
      // 有没有同一段里的 "]"？
      const close = text.indexOf("]", index);
      if (close === -1) {
        // 未闭合：缓冲起来等下一个 chunk（但有上限）
        const rest = text.slice(index);
        if (rest.length > MAX_PENDING_CHARS) {
          out += rest;
        } else {
          pending = rest;
        }
        return out;
      }
      const candidate = text.slice(index, close + 1);
      // 嵌套方括号：候选里还有 "["，说明不是引用
      if (candidate.slice(1, -1).includes("[")) {
        out += candidate;
        index = close + 1;
        continue;
      }
      out += resolveOpen(candidate);
      index = close + 1;
    }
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
  for (const match of text.matchAll(MARKER)) {
    const number = Number(match[1]);
    if (!valid.has(number) && !bad.includes(number)) bad.push(number);
  }
  return bad;
}
