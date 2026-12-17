/** 轻松语境可选的颜文字。提示词示例和流式去重使用同一份清单。 */
export const KAOMOJI_LIST = ["(＾▽＾)", "(*^▽^*)", "(・ω・)"] as const;

/** 括号内部的表情体，供 style.ts 查表（输入形如「＾▽＾」，不含两侧括号） */
export const KAOMOJI_FACES: ReadonlySet<string> = new Set(
  KAOMOJI_LIST.map((face) => face.slice(1, -1)),
);
