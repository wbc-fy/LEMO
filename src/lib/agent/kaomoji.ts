/**
 * 模型按当下语气选情绪，具体款式由这里随机挑（2026-12-19：加宽到 14 类、每类 4 款）。
 * 口令只给情绪名，不给整排符号，避免模型照抄成一串表情。
 */
const moods: Record<string, readonly string[]> = {
  开心: ["(๑ˊᗜˋ๑)", "(ﾉ´ヮ´)", "(｡･ω･｡)", "(=^･ω･^=)"],
  忍笑: ["(๑´ლ`๑)", "(≧艸≦*)", "(つ≧▽≦)", "(￣▽￣)"],
  得意: ["( •̀ ω •́ ✧)", "(๑•̀ㅂ•́و✧)", "(￣︶￣*)", "(⌐■_■)"],
  惊喜: ["(ﾉ◕ヮ◕✧)", "(✧ω✧)", "(๑˃̵ᴗ˂̵)", "(°〇°)"],
  偷瞄: ["(｡•̀ᴗ-✧)", "(￢ω￢)", "(〃▽〃)", "(๑•́ ₃ •̀๑)"],
  震惊: ["(⊙_⊙;)", "(꒪꒫꒪)", "(°ロ° !)", "(☉_☉)"],
  无奈: ["(；￣Д￣)", "(눈_눈)", "(；一一)", "(´-ω-`)"],
  心疼: ["(っ˘̩╭╮˘̩っ)", "(´；ω；`)", "(｡•́︿•̀｡)", "(っ- ‸ - ς)"],
  期待: ["(๑✧◡✧๑)", "(੭ˊᵕˋ)", "(✪ω✪)", "(☆▽☆)"],
  吐槽: ["(￣_￣|||)", "(¬_¬)", "( ˘•ω•˘ )", "(；・∀・)"],
  释然: ["(´▽`ʃ♡ƪ)", "(˘▽˘)", "(๑¯ω¯๑)", "(´ω`)"],
  认真: ["(๑•̀ㅂ•́)", "( • ̀ω•́ )", "(｀・ω・´)", "(•̀_•́)"],
  害羞: ["(⁄ ⁄•⁄ω⁄•⁄ ⁄)", "(〃ω〃)", "(๑////๑)", "(๑´ㅂ`๑)"],
  困: ["(－_－)", "(∪.∪ )", "(￣o￣)", "(=_=)"],
};

export const KAOMOJI_LIST = Object.values(moods).flat();
// 直答仅提供可选情绪，不向模型展示一长串可模仿的符号。
export const MOOD_NAMES = Object.keys(moods).join("、");

export function moodFace(mood: unknown) {
  if (typeof mood !== "string" || !Object.hasOwn(moods, mood)) return "";
  const faces = moods[mood];
  return faces[Math.floor(Math.random() * faces.length)];
}

export function variedFace(face: string, recent: readonly string[]) {
  if (!face || !recent.length) return face;
  // 让表情之间至少留两轮纯文字。用户发的表情不参与计算。
  if (recent.slice(0, 2).some((line) => {
    const body = line.match(/\(([^()\r\n]{1,24})\)$/u)?.[1];
    return body && KAOMOJI_FACES.has(body);
  })) return "";
  const normalized = face.replace(/^（/, "(").replace(/）$/, ")");
  const group = Object.values(moods).find((faces) => faces.includes(normalized));
  if (!group) return face;
  if (!recent.some((line) => line.endsWith(normalized))) return face;
  return group.find((candidate) => candidate !== normalized) ?? face;
}

export const KAOMOJI_FACES: ReadonlySet<string> = new Set(
  // 历史对话里的简单款仍可识别去重，不再把它们作为新回复的默认示范。
  [...KAOMOJI_LIST, "(＾▽＾)", "(*^▽^*)", "(・ω・)"].map((face) => face.slice(1, -1)),
);
