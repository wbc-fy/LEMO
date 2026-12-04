/**
 * 小乐颜文字单一真相源（2026-12-04 收口）。
 *
 * 以前提示词（prompts.ts）和服务端兜底清洗（style.ts）各写死同样三个：
 * 改一处忘另一处就静默漂移——要么提示词答应的颜文字被清洗掉，
 * 要么兜底补出来的颜文字不在提示词示例里，模型下一轮照着历史学样。
 * 现在只在这里定义，两边都从这里取。
 */

/** 允许出现的颜文字全量（提示词示例 + 服务端识别白名单） */
export const KAOMOJI_LIST = ["(＾▽＾)", "(*^▽^*)", "(・ω・)"] as const;

/** 缺省颜文字；模型整轮没按约定收口时补这一个 */
export const DEFAULT_KAOMOJI = KAOMOJI_LIST[0];

/** 括号内部的表情体，供 style.ts 查表（输入形如「＾▽＾」，不含两侧括号） */
export const KAOMOJI_FACES: ReadonlySet<string> = new Set(
  KAOMOJI_LIST.map((face) => face.slice(1, -1)),
);
