import type { Kit, Post } from "@lemo/api-client/domain";

export function randomScore(seed: number, id: string) {
  let hash = seed;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

// 稳定属性单独分组。识图词不写入长期兴趣，同一帖子的话题总贡献有上限。
export function kitFeatures(k: Pick<Kit, "id" | "brand" | "grade" | "scale" | "productType">) {
  return [k.brand && "brand:"+k.brand, k.grade !== "other" && k.grade && "grade:"+k.grade,
    k.scale && "scale:"+k.scale, k.productType && "type:"+k.productType, "kit:"+k.id].filter(Boolean) as string[];
}
export function postFeatures(p: Pick<Post, "kitId" | "authorId" | "tags" | "board">) {
  return [p.kitId && "kit:"+p.kitId, p.authorId && "author:"+p.authorId, p.board && "board:"+p.board,
    ...new Set((p.tags ?? []).slice(0, 5).map(t => "topic:"+t))].filter(Boolean) as string[];
}
// 旧记录没有 level，按普通浏览处理。广场仍使用原有的去重和衰减规则。
export type Visit = { look?:import("./kitLooks").LookMemory; id: string; at: number; keys: string[]; level?: 2 | 3 };
export type Interests = Map<string, number>;
export function profile(visits: Visit[], now: number) {
  const scores: Interests = new Map();
  for (const visit of visits) {
    const value = 0.5 ** (Math.max(0, now - visit.at) / (14 * 86400000));
    for (const key of visit.keys) scores.set(key, (scores.get(key) ?? 0) + value);
  }
  return scores;
}
export function affinity(keys: string[], scores?: Interests) {
  if (!scores) return 0;
  let strong = 0, topics = 0;
  for (const key of keys) {
    const value = Math.min(1, (scores.get(key) ?? 0) / 2);
    if (key.startsWith("topic:")) topics += value;
    else strong += value * (key.startsWith("kit:") ? 1 : key.startsWith("brand:") || key.startsWith("author:") ? .6 : .25);
  }
  return Math.min(1, strong + Math.min(.2, topics * .1));
}

export function addVisit(visits: Visit[], visit: Visit) {
  return [visit, ...visits.filter(v => v.id !== visit.id)].slice(0, 100);
}
