import { rankMatches } from "@/lib/searchRank";
export { rankSearchKits } from "@/lib/searchRank";
/**
 * 指南 02 全局搜索的纯函数与常量（无副作用，单测见 tests/lib/search.test.ts）。
 * - 标签与值域、URL 解析、历史合并/清洗、客户端过滤（模型/设计师）
 */
import type { BuildModelSummary,  ModPart, Post } from "@/lib/types";
import type { ModPartDesigner } from "@/lib/api";

export type SearchTab = "all" | "parts" | "designers" | "notes" | "models";

export const SEARCH_TABS: { key: SearchTab; label: string }[] = [
  { key: "all", label: "综合" },
  { key: "parts", label: "改件" },
  { key: "designers", label: "设计师" },
  { key: "notes", label: "笔记" },
  { key: "models", label: "模型" },
];

export {
  SEARCH_HISTORY_KEY, SEARCH_HISTORY_LIMIT, SEARCH_STATE_KEY, parseSearchHistory, pushSearchHistory,
} from "@/lib/searchHistory";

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

/**
 * 联想词高亮切分（搜索建议面板）：把命中片段切出来单独标色，命中段 hit=true。
 * 只切第一处、大小写不敏感、忽略关键词首尾空白；没命中就原样返回一段。
 */
export function splitSearchHighlight(text: string, keyword: string): { text: string; hit: boolean }[] {
  const kw = keyword.trim();
  if (!kw) return [{ text, hit: false }];
  const at = text.toLowerCase().indexOf(kw.toLowerCase());
  if (at < 0) return [{ text, hit: false }];
  const parts: { text: string; hit: boolean }[] = [];
  if (at > 0) parts.push({ text: text.slice(0, at), hit: false });
  parts.push({ text: text.slice(at, at + kw.length), hit: true });
  const rest = text.slice(at + kw.length);
  if (rest) parts.push({ text: rest, hit: false });
  return parts;
}
