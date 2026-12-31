import "server-only";

import { KAOMOJI_FACES, variedFace } from "@lemo/mascot/kaomoji";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
// 默认以表情呈现、显式选择表情样式或键帽的字素才移除。保留箭头、勾选等文本符号。
const EMOJI_GRAPHEME = /\p{Emoji_Presentation}(?!\uFE0E)|\p{Emoji}\uFE0F|[#*0-9]\uFE0F?\u20E3/u;
const FACE_CANDIDATE = /[（(][^（）()\r\n]{0,24}(?:[）)]|(?![\s\S]))/gu;
// 颜文字清单与提示词同源（kaomoji.ts），避免把形似表情的公式或型号移出正文。

export function stripEmoji(text: string): string {
  return Array.from(graphemes.segment(text), ({ segment }) => segment)
    .filter((segment) => !EMOJI_GRAPHEME.test(segment))
    .join("");
}

/** 流式清理小乐回复。保留分片末尾尚未完整的字素和短括号，等待下一片判定。 */
export function createReplyStyler(history: readonly { role: string; content: string }[] = []) {
  // 仅看本会话最近三条小乐回复，不跨用户保存状态，也不拿用户发的表情凑数。
  const recent = history.filter((row) => row.role === "assistant").slice(-3).reverse()
    .map((row) => row.content.trimEnd().replace(/（([^（）]{1,24})）$/, "($1)"));
  let pendingGrapheme = "";
  let pendingFace = "";
  let lastFace = "";

  function read(text: string, flush: boolean): string {
    const incoming = pendingGrapheme + text;
    // 半个代理对可能属于修饰符，必须和前一个字素一起留到下一片。
    const highSurrogate = !flush && /[\uD800-\uDBFF]$/u.test(incoming) ? incoming.slice(-1) : "";
    const segmentable = incoming.slice(0, incoming.length - highSurrogate.length);
    const segments = Array.from(graphemes.segment(segmentable), ({ segment }) => segment);
    pendingGrapheme = flush ? "" : (segments.pop() ?? "") + highSurrogate;
    const visible = pendingFace + segments.filter((segment) => !EMOJI_GRAPHEME.test(segment)).join("");
    pendingFace = "";

    return visible.replace(FACE_CANDIDATE, (candidate) => {
      const closer = candidate.startsWith("(") ? ")" : "）";
      if (candidate.endsWith(closer) && KAOMOJI_FACES.has(candidate.slice(1, -1))) {
        lastFace = candidate;
        return "";
      }
      if (!flush && !/[）)]$/u.test(candidate)) {
        pendingFace = candidate;
        return "";
      }
      return candidate;
    });
  }

  return {
    push(text: string): string {
      return read(text, false);
    },
    /** 尚未输出的缓冲内容（字素半个 + 未闭合括号候选）；用于"是否已有有效正文"的非破坏性判断。 */
    pending(): string {
      return pendingGrapheme + pendingFace;
    },
    finish(completed: boolean): string {
      const tail = read("", true);
      return completed ? tail + variedFace(lastFace, recent) : tail;
    },
  };
}
