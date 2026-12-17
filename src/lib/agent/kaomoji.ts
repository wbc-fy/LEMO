/** 模型按当下语气选用。只在最近用过同一个表情时，才从同组换一个。 */
const moods: Record<string, readonly string[]> = {
  忍笑: ["(๑´ლ`๑)", "(≧艸≦*)", "(つ≧▽≦)"],
  得意: ["( •̀ ω •́ ✧)", "(๑•̀ㅂ•́و✧)", "(￣︶￣*)"],
  惊喜: ["(ﾉ◕ヮ◕✧)", "(✧ω✧)", "(๑˃̵ᴗ˂̵)"],
  偷瞄: ["(｡•̀ᴗ-✧)", "(￢ω￢)", "(〃▽〃)"],
  震惊: ["(⊙_⊙;)", "(꒪꒫꒪)", "(°ロ° !)"],
  无奈: ["(；￣Д￣)", "(눈_눈)", "(；一一)"],
  心疼: ["(っ˘̩╭╮˘̩っ)", "(´；ω；`)", "(｡•́︿•̀｡)"],
  期待: ["(๑✧◡✧๑)", "(੭ˊᵕˋ)", "(✪ω✪)"],
  开心: ["(๑ˊᗜˋ๑)", "(ﾉ´ヮ´)", "(｡･ω･｡)"],
};

export const KAOMOJI_LIST = Object.values(moods).flat();
export const KAOMOJI_GUIDE = Object.entries(moods)
  .map(([mood, faces]) => mood + " " + faces.join(" "))
  .join("，");

export function variedFace(face: string, recent: readonly string[]) {
  if (!face || !recent.length) return face;
  const normalized = face.replace(/^（/, "(").replace(/）$/, ")");
  const group = Object.values(moods).find((faces) => faces.includes(normalized));
  if (!group) return face;
  const lastUsed = (candidate: string) =>
    recent.findIndex((line) => line.endsWith(candidate));
  if (lastUsed(normalized) < 0) return face;
  return group.find((candidate) => lastUsed(candidate) < 0) ??
    group.reduce((older, next) => lastUsed(next) > lastUsed(older) ? next : older);
}

export const KAOMOJI_FACES: ReadonlySet<string> = new Set(
  // 历史对话里的简单款仍可识别去重，不再把它们作为新回复的默认示范。
  [...KAOMOJI_LIST, "(＾▽＾)", "(*^▽^*)", "(・ω・)"].map((face) => face.slice(1, -1)),
);
