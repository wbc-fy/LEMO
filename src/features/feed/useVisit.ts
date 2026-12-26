"use client";

import type { LookMemory } from "@/lib/kitLooks";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { addVisit, savesSearches, visitKey, visitsFor } from "@/lib/discovery";

const subscribe = (notify: () => void) => pb().authStore.onChange(notify);
export function useVisit(
  id: string | undefined,
  keys: string[],
  look?: LookMemory,
) {
  const recorded = useRef<number | undefined>(undefined);
  const latest = useRef(look);
  useEffect(() => {
    latest.current = look;
  }, [look]);
  const owner = useSyncExternalStore(subscribe, sessionUserId, () => null);
  // 首次加载大图库可能晚于有效浏览计时。仅补充本次已经写入且未清除的记录。
  useEffect(() => {
    if (
      !id ||
      !look ||
      !recorded.current ||
      !savesSearches() ||
      sessionUserId() !== owner
    )
      return;
    const visits = visitsFor(owner);
    const row = visits.find((v) => v.id === id && v.at === recorded.current);
    if (!row) return;
    row.look = look;
    try {
      localStorage.setItem(visitKey(owner), JSON.stringify(visits));
    } catch {
      /* 存储不可用 */
    }
  }, [id, look, owner]);
  const encoded = JSON.stringify(keys);
  useEffect(() => {
    recorded.current = undefined;
    if (!id || !savesSearches()) return;
    let timer: number;
    function start() {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => {
        if (!id || !savesSearches() || sessionUserId() !== owner) return;
        recorded.current = Date.now();
        const visits = addVisit(visitsFor(owner), {
          id,
          keys: JSON.parse(encoded),
          at: recorded.current,
          look: latest.current,
        });
        try {
          localStorage.setItem(visitKey(owner), JSON.stringify(visits));
        } catch {
          /* 存储不可用 */
        }
      }, 3000);
    }
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [id, encoded, owner]);
}
