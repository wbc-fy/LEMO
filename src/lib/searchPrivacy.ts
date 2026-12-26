import { storageKeys } from "./config";
import { SEARCH_HISTORY_KEY, SEARCH_STATE_KEY } from "@/features/search/searchUtils";
import { MODPART_SEARCH_HISTORY_KEY } from "@/features/modparts/modPartSearchHistoryStore";

export { savesSearches } from "./discovery";

export const KIT_FIRST_PAGE_KEY = "lemo.kits.firstPage.";

// 清除后，返回旧页面也不能恢复之前的关键词。
export let searchGeneration = 0;

export function clearSearches() {
  searchGeneration++;
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i);
    if (key?.startsWith("lemo.discovery.views.v1.")) window.localStorage.removeItem(key);
  }
  window.localStorage.removeItem(SEARCH_HISTORY_KEY);
  window.localStorage.removeItem(MODPART_SEARCH_HISTORY_KEY);
  window.sessionStorage.removeItem(SEARCH_STATE_KEY);
  // 发现页返回快照含关键词和结果，覆盖按模型分别存储的快照。
  for (let index = window.sessionStorage.length - 1; index >= 0; index--) {
    const key = window.sessionStorage.key(index);
    if (key?.startsWith("lemo.modparts.discovery.") || key?.startsWith(KIT_FIRST_PAGE_KEY)) window.sessionStorage.removeItem(key);
  }
}

export function setSearchSaving(enabled: boolean) {
  if (enabled) window.localStorage.removeItem(storageKeys.searchPaused);
  else {
    window.localStorage.setItem(storageKeys.searchPaused, "1");
    clearSearches();
  }
}
