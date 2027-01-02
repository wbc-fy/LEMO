"use client";

import type { LookMemory } from "@lemo/model-library/kitLooks";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { addVisit, savesSearches, visitKey, visitsFor } from "@/lib/discovery";
import { searchGeneration } from "@/lib/searchPrivacy";

const subscribe = (notify: () => void) => pb().authStore.onChange(notify);
export function useVisit(
  id: string | undefined,
  keys: string[],
  look?: LookMemory,
) {
  const recorded = useRef<number | undefined>(undefined);
  const priceInterest = useRef<(() => void) | undefined>(undefined);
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
    const generation = searchGeneration;
    const kit = id.startsWith("kit:");
    let timer: number;
    let deepTimer: number;
    let price = false;
    function active() {
      return document.visibilityState === "visible" && savesSearches() &&
        generation === searchGeneration && sessionUserId() === owner;
    }
    // 加深本次浏览，不刷新时间，也不复活已清空或由其他标签页替换的记录。
    function deepen(level: 2 | 3) {
      if (!active() || !recorded.current) return;
      const visits = visitsFor(owner);
      const row = visits.find(v => v.id === id && v.at === recorded.current);
      if (!row || (row.level ?? 1) >= level) return;
      row.level = level;
      try { localStorage.setItem(visitKey(owner), JSON.stringify(visits)); } catch { /* 存储不可用 */ }
    }
    if (kit) priceInterest.current = () => {
      if (!active()) return;
      price = true;
      deepen(3);
    };
    function start() {
      clearTimeout(timer);
      clearTimeout(deepTimer);
      if (!active()) return;
      if (kit) deepTimer = window.setTimeout(() => deepen(2), 15000);
      if (recorded.current) return;
      timer = window.setTimeout(() => {
        if (!id || !active()) return;
        recorded.current = Date.now();
        const previous = visitsFor(owner);
        const repeat = previous.some(v => v.id === id && recorded.current! - v.at <= 14 * 86400000);
        const visits = addVisit(previous, {
          id,
          keys: JSON.parse(encoded),
          at: recorded.current,
          look: latest.current,
          level: kit && (price || repeat) ? 3 : undefined,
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
      clearTimeout(deepTimer);
      priceInterest.current = undefined;
      document.removeEventListener("visibilitychange", start);
    };
  }, [id, encoded, owner]);
  return () => priceInterest.current?.();
}
