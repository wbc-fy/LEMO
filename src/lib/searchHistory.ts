// 存储键由读取、写入和隐私清理共用。全站搜索和改件搜索分别保留自己的历史。
export const SEARCH_HISTORY_KEY = "lemo.search.history.v1";
export const SEARCH_HISTORY_LIMIT = 10;
export const SEARCH_STATE_KEY = "lemo.search.state.v1";
export const MODPART_SEARCH_HISTORY_KEY = "lemo.modparts.search.history.v1";
export const KIT_FIRST_PAGE_KEY = "lemo.kits.firstPage.";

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
