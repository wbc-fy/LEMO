"use client";

import { useEffect, useRef } from "react";
import type { SearchTab } from "./searchUtils";

// 只在独立搜索页没有可退的站内记录时补一个同页返回点，避免 WebView 直接退出应用。
export function useSearchExit(initialTab: SearchTab) {
  const fallback = initialTab === "models" ? "/kits" : initialTab === "parts" ? "/mod-parts" : "/";
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const nav = (window as Window & { navigation?: { canGoBack: boolean } }).navigation;
    const direct = history.state?.lemoSearchRoot === true || !(nav?.canGoBack ?? (history.length > 1));
    if (direct && !history.state?.lemoSearchRoot) {
      try {
        history.pushState({ ...history.state, lemoSearchRoot: true }, "");
      } catch { /* 仍可使用顶部返回按钮 */ }
    }
    const back = () => {
      if (location.pathname === "/search" && !history.state?.lemoSearchRoot &&
          (direct || timer.current !== undefined)) location.replace(fallback);
    };
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
      window.clearTimeout(timer.current);
    };
  }, [fallback]);

  return () => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.clearTimeout(timer.current);
    // WebView 可能保留 history.length 却无法执行 back。只有仍停在搜索页时才兜底。
    timer.current = window.setTimeout(() => {
      if (location.pathname === "/search") location.replace(fallback);
    }, 650);
  };
}
