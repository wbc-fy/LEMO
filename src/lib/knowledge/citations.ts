import "server-only";

/**
 * 流式引用处理（P2-D / R6 第 8 条）。
 *
 * 为什么不能"先发后删"：模型可能输出 `[S9]`，而本轮只有 3 条证据。若先原样推给用户、
 * 结束后再改，用户已经看到虚构引用。因此这里在**推流前**逐段处理：
 * - 只保留本轮真实存在的编号；
 * - 编号可能被 chunk 边界切开（`[S` + `3]`），需跨 chunk 缓冲不完整的方括号片段；
 * - 非法编号替换为中性文本（不暴露"编号错误"这类内部细节）。
 */

const MARKER = /\[S(\d{1,2})\]/g;

export type CitationFilter = {
  /** 处理一段增量文本，返回可安全发送的文本（可能为空） */
  push(delta: string): string;
  /** 流结束时把缓冲的残留吐出来 */
  flush(): string;
  /** 本轮实际出现的合法编号（去重、升序） */
  used(): number[];
};

export function createCitationFilter(validMarkers: number[]): CitationFilter {
  const valid = new Set(validMarkers);
  const seen = new Set<number>();
  /** 跨 chunk 的未闭合片段（只可能是以 "[" 开头、尚未出现 "]" 的尾部） */
  let pending = "";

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
      // 找到下一个 "]"，看是否在本次文本内
      const close = text.indexOf("]", index);
      if (close === -1) {
        pending = text.slice(index);
        return out;
      }
      const candidate = text.slice(index, close + 1);
      const match = /^\[S(\d{1,2})\]$/.exec(candidate);
      if (match) {
        const number = Number(match[1]);
        if (valid.has(number)) {
          seen.add(number);
          out += candidate;
        } else {
          out += "（来源略）";
        }
      } else {
        out += candidate;
      }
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
      // 未闭合的 "[" 片段按普通文本吐出（不是引用）
      return rest;
    },
    used() {
      return [...seen].sort((a, b) => a - b);
    },
  };
}

/** 流结束后的兜底检查：正文里是否残留非法编号（用于断言/告警） */
export function findInvalidMarkers(text: string, validMarkers: number[]): number[] {
  const valid = new Set(validMarkers);
  const bad: number[] = [];
  for (const match of text.matchAll(MARKER)) {
    const number = Number(match[1]);
    if (!valid.has(number) && !bad.includes(number)) bad.push(number);
  }
  return bad;
}
