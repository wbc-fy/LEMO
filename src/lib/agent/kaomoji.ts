/**
 * 模型按当下语气选情绪，具体款式由这里随机挑。
 *
 * 2026-12-19：不再对出现频率设硬性标准，让模型自己决定；这里只负责「款式够多、别重复」。
 * 口令只给情绪名，不给整排符号，避免模型照抄成一串表情。
 */
const moods: Record<string, readonly string[]> = {
  困惑: ["(・・?)", "(๑•̌.•̑๑)", "(⊙.☉)"],
  生气: ["(｡•ˇ‸ˇ•｡)", "(╬￣皿￣)", "(๑•̀д•́๑)"],
  害怕: ["(º﹏º)", "(°△°;)", "(⊙﹏⊙)"],
  嫌弃: ["(；¬д¬)", "(﹁﹏﹁)", "(눈﹏눈)"],
  开心: ["(๑ˊᗜˋ๑)", "(ﾉ´ヮ´)", "(｡･ω･｡)", "(=^･ω･^=)", "(๑>ᴗ<๑)"],
  忍笑: ["(๑´ლ`๑)", "(≧艸≦*)", "(つ≧▽≦)", "(￣▽￣)", "(๑´艸`๑)"],
  得意: ["( •̀ ω •́ ✧)", "(๑•̀ㅂ•́✧)", "(￣︶￣*)", "(⌐■_■)", "(๑˃̀ᴗ˂́)"],
  惊喜: ["(ﾉ◕ヮ◕✧)", "(✧ω✧)", "(๑˃̵ᴗ˂̵)", "(°〇°)", "(✪▽✪)"],
  偷瞄: ["(｡•̀ᴗ-✧)", "(￢ω￢)", "(〃▽〃)", "(๑◕ᴗ◕๑)", "(◕ᴗ◕✿)"],
  震惊: ["(⊙_⊙;)", "(꒪꒫꒪)", "(°ロ° !)", "(☉_☉)", "(ﾟдﾟ)"],
  无奈: ["(；￣Д￣)", "(눈_눈)", "(；一一)", "(´-ω-`)", "(￣ω￣;)"],
  心疼: ["(っ˘̩╭╮˘̩っ)", "(´；ω；`)", "(｡•́︿•̀｡)", "(っ- ‸ - ς)", "(｡•́︵•̀｡)"],
  期待: ["(๑✧◡✧๑)", "(੭ˊᵕˋ)", "(✪ω✪)", "(☆▽☆)", "(๑•̀ㅁ•́ฅ)"],
  吐槽: ["(￣_￣|||)", "(¬_¬)", "( ˘•ω•˘ )", "(；・∀・)", "(￣ε￣)"],
  释然: ["(´▽`ʃ♡ƪ)", "(˘▽˘)", "(๑¯ω¯๑)", "(´ω`)", "(๑ˊ▽ˋ๑)"],
  认真: ["(๑•̀ㅂ•́)", "( • ̀ω•́ )", "(｀・ω・´)", "(•̀_•́)", "(๑•̀ᗜ•́)"],
  害羞: ["(⁄ ⁄•⁄ω⁄•⁄ ⁄)", "(〃ω〃)", "(๑////๑)", "(๑´ㅂ`๑)", "(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)"],
  困: ["(－_－)", "(∪.∪ )", "(￣o￣)", "(=_=)", "(´～`)"],
  撒娇: ["(๑´• ₃ •̀๑)", "(｡>﹏<｡)", "(๑˘ ₃ ˘๑)", "(◍•ᴗ•◍)", "(っ˘ω˘ς)"],
  得意洋洋: ["(๑✧∀✧๑)", "(๑•̀ᴗ•́✧)", "(✧◡✧)", "(๑˃ᴗ˂๑)", "(๑>◡<๑)"],
};

// 只认小乐回复末尾的已知颜文字。复杂表情仅在对话状态卡显示。
const expressionByFace = new Map<string, string>();
for (const [name, sprite] of Object.entries({
  困惑: "puzzled", 生气: "angry", 害怕: "scared", 嫌弃: "disgusted",
  开心: "happy", 偷瞄: "wink", 得意: "proud", 得意洋洋: "proud",
  惊喜: "wow", 期待: "wow", 害羞: "shy",
})) {
  for (const face of moods[name]) expressionByFace.set(face, sprite);
}

export function replyExpression(text: string) {
  const face = text.slice(-40).trimEnd().match(/[（(]([^（）()\r\n]{1,24})[)）]$/u);
  return face ? expressionByFace.get(`(${face[1]})`) : undefined;
}

export const KAOMOJI_LIST = Object.values(moods).flat();
// 直答仅提供可选情绪，不向模型展示一长串可模仿的符号。
export const MOOD_NAMES = Object.keys(moods).join("、");

export function moodFace(mood: unknown) {
  if (typeof mood !== "string" || !Object.hasOwn(moods, mood)) return "";
  const faces = moods[mood];
  return faces[Math.floor(Math.random() * faces.length)];
}

/**
 * 同款不要连着用。
 *
 * 2026-12-19：去掉「两轮内必须留白」的硬性标准——是否出现由模型决定；
 * 这里只做一件事：如果这条脸和上一条一样，就从同一情绪里换一个。
 */
export function variedFace(face: string, recent: readonly string[]) {
  if (!face || !recent.length) return face;
  const normalized = face.replace(/^（/, "(").replace(/）$/, ")");
  const previous = recent[0] ?? "";
  const previousFace = previous.match(/\(([^()\r\n]{1,24})\)$/u)?.[1];
  if (!previousFace || !KAOMOJI_FACES.has(previousFace)) return face;
  const group = Object.values(moods).find((faces) => faces.includes(normalized));
  if (!group) return face;
  if (previousFace !== normalized.slice(1, -1)) return face;
  return group.find((candidate) => candidate !== normalized) ?? face;
}

export const KAOMOJI_FACES: ReadonlySet<string> = new Set(
  // 历史对话里的简单款仍可识别去重，不再把它们作为新回复的默认示范。
  [...KAOMOJI_LIST, "(＾▽＾)", "(*^▽^*)", "(・ω・)"].map((face) => face.slice(1, -1)),
);
