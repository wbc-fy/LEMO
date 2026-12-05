/**
 * 指南 02 全局搜索的纯函数与常量（无副作用，单测见 tests/lib/search.test.ts）。
 * - 标签与值域、URL 解析、历史合并/清洗、客户端过滤（模型/设计师）
 */
import type { BuildModelSummary } from "@/lib/types";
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

/** URL 解析：未知 tab 兜底综合；q 去掉首尾空白 */
export function parseSearchUrl(search: string): { q: string; tab: SearchTab } {
  const params = new URLSearchParams(search);
  const q = (params.get("q") ?? "").trim();
  const rawTab = params.get("tab") ?? "";
  const tab = SEARCH_TABS.some((t) => t.key === rawTab) ? (rawTab as SearchTab) : "all";
  return { q, tab };
}

/** 模型按名称/系列/品类匹配（型号库是静态目录，客户端过滤即可） */
export function filterSearchModels(models: BuildModelSummary[], keyword: string): BuildModelSummary[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return [];
  return models.filter(
    (m) =>
      m.name.toLowerCase().includes(kw) ||
      m.series.toLowerCase().includes(kw) ||
      m.category.toLowerCase().includes(kw)
  );
}

/** 设计师按昵称/乐模号匹配（索引本身按公开作品数排序，这里只做过滤） */
export function filterSearchDesigners(designers: ModPartDesigner[], keyword: string): ModPartDesigner[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return [];
  return designers.filter(
    (d) => d.name.toLowerCase().includes(kw) || d.handle.toLowerCase().includes(kw)
  );
}
