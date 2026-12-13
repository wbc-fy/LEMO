/**
 * 改件发现页的本地搜索历史（Batch 02C）。
 *
 * 口径：
 * - 只存**当前设备**的 localStorage，不随任何请求上传服务端；没有服务端热搜/推荐。
 * - 只记录用户**明确提交**（回车 / 点历史关键词）的有效搜索，不记录每次输入变化。
 * - 去空白、去重（新词置顶）、最多 10 条；点击历史会把它重新置顶。
 * - 历史是不可信输入：坏 JSON / 非数组 / 脏项一律丢弃，不因一条脏值炸整份。
 * - 隐私模式或存储被禁用：读返回空、写静默失败，本会话内仍可用（内存态由调用方持有）。
 *
 * 与全局搜索（`lemo.search.history.v1`）分开存：两处是不同发现入口，
 * 共享一份会互相稀释 10 条上限。解析/置顶复用 searchUtils 的同一套纯函数。
 */
import { parseSearchHistory, pushSearchHistory, SEARCH_HISTORY_LIMIT } from "@/features/search/searchUtils";

export const MODPART_SEARCH_HISTORY_KEY = "lemo.modparts.search.history.v1";
export const MODPART_SEARCH_HISTORY_LIMIT = SEARCH_HISTORY_LIMIT;
/** 单条上限与全局搜索一致（超长垃圾词不占位置） */
const MAX_TERM_LENGTH = 40;

/** localStorage 原始值 → 合法历史（坏值/超长/重复丢弃，截到上限） */
export function parseModPartSearchHistory(raw: string | null): string[] {
  return parseSearchHistory(raw).slice(0, MODPART_SEARCH_HISTORY_LIMIT);
}

/** 记录一次明确提交：置顶、去重、截断；空白/超长词不记录（返回原列表引用不变） */
export function addModPartSearchHistory(list: string[], keyword: string): string[] {
  const word = keyword.trim();
  if (!word || word.length > MAX_TERM_LENGTH) return list;
  return pushSearchHistory(list, word).slice(0, MODPART_SEARCH_HISTORY_LIMIT);
}

/** 删除单条 */
export function removeModPartSearchHistory(list: string[], keyword: string): string[] {
  return list.filter((item) => item !== keyword);
}

export function readModPartSearchHistory(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return parseModPartSearchHistory(window.localStorage.getItem(MODPART_SEARCH_HISTORY_KEY));
  } catch {
    /* 隐私模式读也会抛（Safari 旧版）：按无历史处理 */
    return [];
  }
}

export function writeModPartSearchHistory(list: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MODPART_SEARCH_HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* 写不进（隐私模式 / 配额满）：本会话内存态仍然可用，不挡搜索 */
  }
}

export function clearModPartSearchHistory(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(MODPART_SEARCH_HISTORY_KEY);
  } catch {
    /* 同上 */
  }
}
