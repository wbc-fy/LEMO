import { rankMatches } from "@/lib/searchRank";
export { rankSearchKits } from "@/lib/searchRank";
/**
 * 指南 02 全局搜索的纯函数与常量（无副作用，单测见 tests/lib/search.test.ts）。
 * - 标签与值域、URL 解析、历史合并/清洗、客户端过滤（模型/用户）
 */
import type { BuildModelSummary,  ModPart, Post } from "@/lib/types";
import type { ModPartDesigner } from "@/lib/api";

export type SearchTab = "all" | "parts" | "users" | "notes" | "models";

export const SEARCH_TABS: { key: SearchTab; label: string }[] = [
  { key: "all", label: "综合" },
  { key: "parts", label: "改件" },
  { key: "users", label: "用户" },
  { key: "notes", label: "笔记" },
  { key: "models", label: "模型" },
];

export {
  SEARCH_HISTORY_KEY, SEARCH_HISTORY_LIMIT, SEARCH_STATE_KEY, parseSearchHistory, pushSearchHistory,
} from "@/lib/searchHistory";

export function searchTab(value?: string) {
  /* `tab=designers` 是 2026-12-18 改「用户」之前的旧链接：继续认，避免收藏/分享失效 */
  const key = value === "designers" ? "users" : value;
  return SEARCH_TABS.find(item => item.key === key)?.key ?? "all";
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

export function rankSearchUsers<T extends ModPartDesigner>(users: T[], keyword: string) {
  return rankMatches(users, keyword, u => ({ primary: [u.name, u.handle] }));
}

export function filterSearchModels(models: BuildModelSummary[], keyword: string) {
  return rankMatches(models, keyword, m => ({ primary: [m.name], secondary: [m.series, m.category] }), true);
}

export function filterSearchUsers(users: ModPartDesigner[], keyword: string) {
  return rankMatches(users, keyword, u => ({ primary: [u.name, u.handle] }), true);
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
