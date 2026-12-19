import "server-only";

import lexicon from "./appearance-words.json";
import { queryGroups } from "./player-semantics";
import type { Kit } from "./public-index";

/**
 * 标签对齐层（tag-first 实验，2026-12-19）。
 *
 * 问题：联网/模型给出的词（军事风、耐把玩、小比例）不一定等于模型库里的标签。
 * 库里实际使用的是「军事、军武、战斗、重型、写实、可动、骨架外露」这类中文标签，
 * 视觉标签甚至没有「军事」二字。直接按原词检索会静默落空。
 *
 * 做法：
 * 1. 从词库（appearance-words）+ 真实视觉标签里整理出一份**库内可用标签**；
 * 2. 模型在产标签时看到这份词表，自己把「军事风」映射到「战斗/重型/写实」；
 * 3. 模型没映射的词，本地按同义词 + 字符相似度补一个近似映射（只作兜底）；
 * 4. 检索时「原词 + 映射标签」一起召回，再由模型判断哪款最匹配。
 */

/* 风格/玩法相关的中文概念；颜色、发型、脸型、身材、性别、服饰不进入硬标签词表。 */
const styleKeys = new Set([
  "重火力",
  "独眼",
  "量产型",
  "厚重",
  "肌肉机",
  "工业风",
  "写实",
  "赛博朋克",
  "浮游炮",
  "科幻",
  "军事",
  "奇幻",
  "重装甲",
  "轻装甲",
  "透明件",
  "外骨骼",
  "机能风",
  "哥特",
  "反派感",
  "多足",
  "兽型",
  "迷彩",
  "沙漠迷彩",
  "数码迷彩",
  "履带",
  "炮击",
  "双刀",
  "盾牌",
  "骨架外露",
  "宽肩",
  "小比例",
  "超变形",
  "水战",
  "暗黑",
  "做旧",
  "消光",
  "骑士风",
  "武士风",
  "华丽",
  "威严",
  "机械",
  "蒸汽朋克",
  "四足",
  "飞行背包",
  "背包",
  "近战武器",
  "巨剑",
  "光束军刀",
  "长枪",
  "步枪",
  "光束步枪",
  "狙击枪",
  "加特林",
  "火箭筒",
  "导弹",
  "头盔",
  "变形",
  "合体",
  "合金",
  "可动",
  "可动手",
  "隐藏水口",
  "免胶",
  "水贴",
  "分色",
  "补色地狱",
  "关节松垮",
  "掉件",
  "组合度",
  "素组",
  "站尸",
  "爆甲",
  "发光",
  "战损",
  "严肃",
]);

const words = lexicon as Record<string, string[]>;

/* 视觉标签里只收风格/玩法，不收颜色、发型、脸型、姿势和角色属性。 */
const visualStyle =
  /科幻|写实|战斗|战争|机械|重型|重装|装甲|武器|头盔|战术|机甲|赛博|蒸汽|迷彩|军|动态|可动|骨架|变形|合体|合金|炮击|狙击|步枪|剑|盾|飞行|背包|机器人|严肃|威严/;

/** 静态词表：appearance-words 里的风格/玩法概念 + 同义词。 */
export function baseVocabulary(): string[] {
  const keys: string[] = [];
  const aliasList: string[] = [];
  for (const [key, values] of Object.entries(words)) {
    if (!styleKeys.has(key)) continue;
    keys.push(key);
    for (const term of values) {
      const value = term.normalize("NFKC").trim();
      if (value.length >= 2 && value.length <= 6) aliasList.push(value);
    }
  }
  return [...new Set([...keys, ...aliasList])];
}

/** 运行时词表：静态词表 + 真实档案里出现过的视觉风格标签（按出现次数取前 60）。 */
export function buildVocabulary(kits: Kit[]): string[] {
  const counts = new Map<string, number>();
  for (const kit of kits) {
    const text = kit.visual ?? "";
    for (const token of text.split(/[、：。；\s]+/)) {
      const term = token.trim();
      if (term.length < 2 || term.length > 6) continue;
      if (!visualStyle.test(term)) continue;
      counts.set(term, (counts.get(term) ?? 0) + 1);
    }
  }
  const visual = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 60)
    .map(([term]) => term);
  const base = baseVocabulary();
  const keys = base.filter((term) => styleKeys.has(term));
  const aliases = base.filter((term) => !styleKeys.has(term));
  // 不在这里截断：prompt 只展示前 90 个，但本地对齐需要完整同义词表。
  return [...new Set([...keys, ...visual, ...aliases])];
}

function bigrams(value: string): Set<string> {
  const chars = [...value];
  const set = new Set<string>();
  for (let i = 0; i < chars.length - 1; i++) set.add(chars[i] + chars[i + 1]);
  return set;
}

/** 字符级相似度：单字重合 40% + 二元组 Dice 60%。只用于兜底，不当作语义理解。 */
export function similarity(a: string, b: string): number {
  const left = [...new Set([...a])];
  const right = new Set([...b]);
  const uni = left.filter((char) => right.has(char)).length / Math.max(left.length, right.size);
  const bigA = bigrams(a);
  const bigB = bigrams(b);
  let common = 0;
  for (const gram of bigA) if (bigB.has(gram)) common += 1;
  const dice = bigA.size + bigB.size ? (2 * common) / (bigA.size + bigB.size) : 0;
  return uni * 0.4 + dice * 0.6;
}

export type TagMatch = { tag: string; terms: string[]; exact: boolean };

/**
 * 把一个外部标签映射到库内标签：
 * 1. 词库同义词（军事 → 军事/军武/military）；
 * 2. 库内精确命中；
 * 3. 字符相似度兜底（军事 → 军绿/战斗/重型 之类，可能很弱，交给模型复核）。
 */
export function alignTags(tags: string[], vocabulary: string[]): TagMatch[] {
  const known = new Set(vocabulary);
  return tags
    .map((raw) => raw.normalize("NFKC").trim())
    .filter(Boolean)
    .map((tag) => {
      const direct = queryGroups([[tag]])[0]?.direct ?? [tag];
      const exact = known.has(tag);
      const scored = vocabulary
        .filter((term) => term !== tag)
        .map((term) => {
          const score =
            direct.includes(term) || term.includes(tag) || tag.includes(term)
              ? 0.8
              : similarity(tag, term);
          return { term, score };
        })
        .filter((item) => item.score >= 0.25)
        .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term))
        .slice(0, 3)
        .map((item) => item.term);
      // 短同义词优先（军事 → 军武），长别名和模糊词往后排，避免截断掉关键短标签。
      const directKnown = direct
        .filter((term) => term !== tag && known.has(term))
        .sort((a, b) => a.length - b.length);
      const terms = [...new Set([tag, ...directKnown, ...scored])];
      return { tag, terms: terms.slice(0, 6), exact };
    });
}
