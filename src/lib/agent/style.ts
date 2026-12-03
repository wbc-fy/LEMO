import "server-only";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
// 默认以表情呈现、显式选择表情样式或键帽的字素才移除。保留箭头、勾选等文本符号。
const EMOJI_GRAPHEME = /\p{Emoji_Presentation}(?!\uFE0E)|\p{Emoji}\uFE0F|[#*0-9]\uFE0F?\u20E3/u;
const FACE_CANDIDATE = /[（(][^（）()\r\n]{0,24}(?:[）)]|(?![\s\S]))/gu;
// 与提示词约定的颜文字一致，避免把形似表情的公式或型号移出正文。
const DEFAULT_FACE = "＾▽＾";
const FACE_EXPRESSIONS = new Set([DEFAULT_FACE, "*^▽^*", "・ω・"]);
const FALLBACK_KAOMOJI = `(${DEFAULT_FACE})`;

export function stripEmoji(text: string): string {
  return Array.from(graphemes.segment(text), ({ segment }) => segment)
    .filter((segment) => !EMOJI_GRAPHEME.test(segment))
    .join("");
}

/** 流式清理小乐回复。保留分片末尾尚未完整的字素和短括号，等待下一片判定。 */
export function createReplyStyler() {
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
      if (candidate.endsWith(closer) && FACE_EXPRESSIONS.has(candidate.slice(1, -1))) {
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
    finish(completed: boolean): string {
      const tail = read("", true);
      return completed ? tail + (lastFace || FALLBACK_KAOMOJI) : tail;
    },
  };
}
