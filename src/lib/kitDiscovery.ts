import { affinity as visitAffinity, kitFeatures, randomScore, type Interests } from "./discovery";
import { rankSearchKits } from "./searchRank";
import { displayKitTitle } from "./kitText";
import { kitGroups, kitMatcher } from "./kitMatching";
import { normalizeSearchTerm } from "./searchTerms";
import type { Kit } from "./types";
import { releaseDays, type Watch } from "./kitWatch";

export type MatchKind = "exact" | "similar" | "suggested";
export type Candidate = { kit: Kit; text: string };
export type Facet = Pick<Kit, "id" | "brand" | "grade" | "scale" | "productType" | "releaseDate"> & { lookKey?:string };
export const sortOptions = [
  { value: "", label: "为你推荐" },
  { value: "low", label: "价格从低到高" },
  { value: "high", label: "价格从高到低" },
  { value: "new", label: "发售从新到旧" },
  { value: "old", label: "发售从旧到新" },
] as const;
export type LibrarySort = typeof sortOptions[number]["value"];

// 仅在严格检索为空时放宽文字。厂商、产品线、比例等先由调用方过滤，条码不猜版本。
export function selectKits(pool: Candidate[], keyword: string, suggest: boolean, visual?: (id: string) => number): { rows: Kit[]; kind: MatchKind } {
  const matches = kitMatcher({ keyword, brand: "", grade: "", scale: "" });
  const rows = pool.filter(({ kit, text }) => matches(kit, text)).map(row => row.kit);
  const groups = kitGroups(keyword).map(group => group.map(normalizeSearchTerm));
  if (rows.length || !suggest || !groups.length || groups.some(([term]) => /^\d{13}$/.test(term))) {
    return { rows: keyword.trim() ? rankSearchKits(rows, keyword, visual) : rows, kind: "exact" };
  }
  // 完整标签优先，再按标题、品番与别名的相邻字和单字重合度排序。
  const chars = Array.from(normalizeSearchTerm(keyword).replace(/[^\p{L}\p{N}]/gu, "")).slice(0, 32);
  const pairs = [...new Set(chars.slice(1).map((ch, i) => chars[i] + ch))];
  const letters = [...new Set(chars)];
  const best = pool.map(({ kit, text }) => {
    const head = normalizeSearchTerm([displayKitTitle(kit), kit.name, kit.aliases, kit.productNo, kit.machineCode, kit.brand].join(" "));
    let score = 0;
    for (const group of groups) if (group.some(term => text.includes(term))) score += 256;
    for (const pair of pairs) if (head.includes(pair)) score += 6;
    for (const ch of letters) if (head.includes(ch)) score++;
    return { kit, score };
  }).filter(hit => hit.score > 0).sort((a,b) => b.score - a.score);
  if (best.length) return { rows: best.slice(0, 12).map(hit => hit.kit), kind: "similar" };
  // 毫无交集时明确标为推荐，优先展示不同厂商。
  const brands = new Set<string>();
  for (const { kit } of pool) {
    if (brands.has(kit.brand ?? "")) continue;
    brands.add(kit.brand ?? "");
    rows.push(kit);
    if (rows.length === 12) break;
  }
  return { rows, kind: "suggested" };
}

export type Taste = { looks?:Map<string,number>; seed: number; watch: Watch; owned: Set<string>; interests?: Interests; interestWeight?: number };

// 每次浏览固定一个种子。只在本机将关注厂商、想买和展柜型号转换为偏好。
export function orderLibrary(rows: Facet[], sort: LibrarySort, taste: Taste, prices: Record<string, number> = {}) {
  const descending = sort === "new" || sort === "high";
  if (sort) {
    const values = rows.map(kit => ({
      kit, value: sort === "low" || sort === "high" ? prices[kit.id] || null : releaseDays(kit.releaseDate, "1970-01-01"),
    }));
    return values.sort((a,b) => {
      if (a.value === null || b.value === null) {
        return Number(a.value === null) - Number(b.value === null) || a.kit.id.localeCompare(b.kit.id);
      }
      return (a.value - b.value) * (descending ? -1 : 1) || a.kit.id.localeCompare(b.kit.id);
    }).map(row => row.kit);
  }
  const { watch, owned, seed } = taste;
  const wished = new Set(watch.wishes.map(w => w.id));
  const brands = new Set(watch.brands.map(b => b.name));
  const affinity = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
  const features = (kit: Facet) => [kit.brand, kit.grade === "other" ? "" : kit.grade, kit.scale, kit.productType];
  for (const kit of rows) {
    const weight = wished.has(kit.id) ? 2 : owned.has(kit.id) ? 1 : 0;
    if (weight) features(kit).forEach((key, i) => {
      if (key) affinity[i].set(key, (affinity[i].get(key) ?? 0) + weight);
    });
  }
  return rows.map(kit => {
    let score = visitAffinity(kitFeatures(kit), taste.interests);
    if (!owned.has(kit.id)) score += taste.looks?.get(kit.id) ?? 0;
    if (kit.brand && brands.has(kit.brand)) score += 0.55;
    if (wished.has(kit.id)) score += 0.65;
    if (owned.has(kit.id)) score -= 0.5;
    features(kit).forEach((key, i) => {
      if (key) score += [0.36, 0.2, 0.12, 0.09][i] * Math.min(1, (affinity[i].get(key) ?? 0) / 2);
    });
    return { kit, score: randomScore(seed, kit.id) + score * (taste.interestWeight ?? 100) / 100 };
  }).sort((a,b) => b.score - a.score || a.kit.id.localeCompare(b.kit.id)).map(row => row.kit);
}
