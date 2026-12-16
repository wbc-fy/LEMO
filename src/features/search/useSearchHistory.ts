"use client";

/**
 * 搜索历史（仅本机保存）：localStorage 读写收在这里，
 * 解析/合并是 pure function（searchUtils），便于单测。
 */
import { savesSearches } from "@/lib/searchPrivacy";
import { useCallback, useEffect, useState } from "react";
import { parseSearchHistory, pushSearchHistory, SEARCH_HISTORY_KEY } from "./searchUtils";

export function useSearchHistory() {
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => {
      try {
        setHistory(savesSearches() ? parseSearchHistory(window.localStorage.getItem(SEARCH_HISTORY_KEY)) : []);
      } catch { setHistory([]); }
    };
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const remember = useCallback((keyword: string) => {
    if (!savesSearches()) return;
    setHistory((prev) => {
      const next = pushSearchHistory(prev, keyword);
      try {
        window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        /* 隐私模式写不进：本会话内仍然可用 */
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    try {
      window.localStorage.removeItem(SEARCH_HISTORY_KEY);
    } catch {
      /* 同上 */
    }
    setHistory([]);
  }, []);

  const remove = useCallback((word: string) => {
    try {
      const latest = parseSearchHistory(window.localStorage.getItem(SEARCH_HISTORY_KEY));
      const next = savesSearches() ? latest.filter(item => item !== word) : [];
      window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      setHistory(next);
    } catch { setHistory(prev => prev.filter(item => item !== word)); }
  }, []);
  return { history, remember, clear, remove };
}
