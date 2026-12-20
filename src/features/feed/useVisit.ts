"use client";

import { useEffect, useSyncExternalStore } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { addVisit, savesSearches, visitKey, visitsFor } from "@/lib/discovery";

const subscribe = (notify: () => void) => pb().authStore.onChange(notify);
export function useVisit(id: string | undefined, keys: string[]) {
  const owner = useSyncExternalStore(subscribe, sessionUserId, () => null);
  const encoded = JSON.stringify(keys);
  useEffect(() => {
    if (!id || !savesSearches()) return;
    let timer: number;
    function start() {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => {
        if (!id || !savesSearches() || sessionUserId() !== owner) return;
        const visits = addVisit(visitsFor(owner), { id, keys: JSON.parse(encoded), at: Date.now() });
        try { localStorage.setItem(visitKey(owner), JSON.stringify(visits)); } catch { /* 存储不可用 */ }
      }, 3000);
    }
    start();
    document.addEventListener("visibilitychange", start);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", start); };
  }, [id, encoded, owner]);
}
