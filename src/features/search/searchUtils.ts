import { displayKitTitle } from "@/lib/kitText";
import { matchesGroups, searchGroups } from "@/lib/searchTerms";
/**
 * 指南 02 全局搜索的纯函数与常量（无副作用，单测见 tests/lib/search.test.ts）。
 * - 标签与值域、URL 解析、历史合并/清洗、客户端过滤（模型/设计师）
 */
import type { BuildModelSummary, Kit, ModPart, Post } from "@/lib/types";
import type { ModPartDesigner } from "@/lib/api";

export type SearchTab = "all" | "parts" | "designers" | "notes" | "models";

export const SEARCH_TABS: { key: SearchTab; label: string }[] = [
  { key: "all", label: "综合" },
  { key: "parts", label: "改件" },
  { key: "designers", label: "设计师" },
  { key: "notes", label: "笔记" },
  { key: "models", label: "模型" },
];

export const SEARCH_HISTORY_KEY = "lemo.search.history.v1";
export const SEARCH_HISTORY_LIMIT = 10;
export const SEARCH_STATE_KEY = "lemo.search.state.v1";

/** 历史记录是不可信输入：坏 JSON/非字符串/超长项一律丢掉，最多 10 条去重 */
export function parseSearchHistory(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const word = item.trim();
      if (!word || word.length > 40 || out.includes(word)) continue;
      out.push(word);
      if (out.length >= SEARCH_HISTORY_LIMIT) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** 新词置顶、去重、截断到上限（提交搜索时调用） */
export function pushSearchHistory(list: string[], keyword: string): string[] {
  const word = keyword.trim();
  if (!word) return list;
  return [word, ...list.filter((item) => item !== word)].slice(0, SEARCH_HISTORY_LIMIT);
}

export function searchTab(value?: string) {
  return SEARCH_TABS.find(item => item.key === value)?.key ?? "all";
}

/** URL 解析：未知 tab 兜底综合；q 去掉首尾空白 */
export function parseSearchUrl(search: string): { q: string; tab: SearchTab } {
  const params = new URLSearchParams(search);
  const q = (params.get("q") ?? "").trim();
  const rawTab = params.get("tab") ?? "";
  const tab = searchTab(rawTab);
  return { q, tab };
}

// 只重排当页，保留服务端按别名、适配范围等命中的结果。同分沿用原顺序。
function normalize(value = "") {
  return value.normalize("NFKC").trim().toLowerCase();
}

type Fields = { primary: string[]; secondary?: (string | undefined)[]; description?: string };

function rankMatches<T>(items: T[], keyword: string, fields: (item: T) => Fields, local = false): T[] {
  const query = normalize(keyword);
  if (!query) return [];
  const groups = searchGroups(query);
  function score({ primary, secondary = [], description }: Fields) {
    const names = primary.map(normalize);
    const tags = secondary.map(normalize);
    const text = normalize(description);
    if (names.includes(query)) return 6;
    if (names.some(name => name.startsWith(query))) return 5;
    if (names.some(name => name.includes(query))) return 4;
    if (tags.includes(query)) return 3;
    if (tags.some(tag => tag.includes(query))) return 2;
    if (text.includes(query)) return 1;
    const values = [...names, ...tags, text];
    return matchesGroups(groups, values) ? 0.5 : 0;
  }
  return items.map(item => ({ item, score: score(fields(item)) }))
    .filter(hit => !local || hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(hit => hit.item);
}

export function rankSearchKits(kits: Kit[], keyword: string) {
  return rankMatches(kits, keyword, k => ({
    primary: [displayKitTitle(k), k.name, k.machineCode ?? "", k.productNo ?? ""],
    secondary: [k.brand, k.grade, k.scale, k.version],
  }));
}

export function rankSearchParts(parts: ModPart[], keyword: string) {
  return rankMatches(parts, keyword, p => ({
    primary: [p.title], secondary: [p.category, p.authorName, p.fitText], description: p.intro,
  }));
}

export function rankSearchNotes(notes: Post[], keyword: string) {
  return rankMatches(notes, keyword, p => ({
    primary: [p.title], secondary: [...(p.tags ?? []), p.authorName], description: p.excerpt,
  }));
}

export function rankSearchDesigners<T extends ModPartDesigner>(designers: T[], keyword: string) {
  return rankMatches(designers, keyword, d => ({ primary: [d.name, d.handle] }));
}

export function filterSearchModels(models: BuildModelSummary[], keyword: string) {
  return rankMatches(models, keyword, m => ({ primary: [m.name], secondary: [m.series, m.category] }), true);
}

export function filterSearchDesigners(designers: ModPartDesigner[], keyword: string) {
  return rankMatches(designers, keyword, d => ({ primary: [d.name, d.handle] }), true);
}
