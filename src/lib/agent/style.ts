import "server-only";

/**
 * 小乐回复风格的服务端兜底（2026-12-02 二次改版）。
 *
 * 提示词负责“让模型愿意这么做”，这里负责“模型不听话时也不翻车”：
 * - stripEmoji：把彩色 emoji、变体符、ZWJ、肤色、旗帜从文本里清掉；
 * - ensureKaomoji：一轮正常回复里没有任何颜文字时，在句尾补一个。
 *
 * 颜文字判定用“一对圆括号/括号”做宽口径：正文括号本来就被提示词禁止，
 * 因此括号里的短表达式按颜文字处理，宁可少补一次也不重复补。
 */

/* 覆盖常见 emoji 区段：BMP 符号区、1F000 表情区、旗帜、肤色、键帽、变体/ZWJ。 */
const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const KAOMOJI_RE = /[（(][^（）()\n]{0,24}[）)]/;

export const FALLBACK_KAOMOJI = "(＾▽＾)";

/** 清掉 emoji；颜文字里的普通符号保留。 */
export function stripEmoji(text: string): string {
  return text.replace(EMOJI_RE, "");
}

/** 文本里是否已经有一个可能是颜文字的括号表达式。 */
export function hasKaomoji(text: string): boolean {
  return KAOMOJI_RE.test(text);
}

/** 没有颜文字就在末尾补一个；已有则原样返回，避免一段回复出现两个。 */
export function ensureKaomoji(text: string): string {
  return hasKaomoji(text) ? text : `${text}${FALLBACK_KAOMOJI}`;
}
