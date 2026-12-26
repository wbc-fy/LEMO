"use client";

import { useEffect, type RefObject } from "react";
import { recordExposure } from "@/lib/kitExposure";
import { savesSearches, searchGeneration } from "@/lib/searchPrivacy";
import type { Kit } from "@/lib/types";

// 不用封面预加载的 rootMargin 判曝光。卡片至少一半在前台可见 600ms 才计入。
export function useKitExposure(list: RefObject<HTMLDivElement | null>, rows: Kit[],
  owner: string, seed: RefObject<number>, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !owner || !list.current || !rows.length ||
        !savesSearches() || typeof IntersectionObserver === "undefined") return;
    const generation = searchGeneration;
    const round = seed.current;
    const visible = new Map<Element, number>();
    const cards = new Map<Element, string>();
    Array.from(list.current.children).forEach((node, i) => {
      if (rows[i]) cards.set(node, rows[i].id);
    });
    let timer: number;
    function flush() {
      clearTimeout(timer);
      if (document.visibilityState !== "visible" || generation !== searchGeneration) return;
      const now = performance.now();
      const seen: string[] = [];
      let delay = Infinity;
      for (const [node, due] of visible) {
        if (due > now) delay = Math.min(delay, due - now);
        else {
          const id = cards.get(node);
          if (id && node.isConnected) seen.push(id);
          visible.delete(node);
          observer.unobserve(node);
          cards.delete(node);
        }
      }
      if (seen.length) recordExposure(owner, round, seen, generation);
      if (Number.isFinite(delay)) timer = window.setTimeout(flush, Math.ceil(delay));
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && cards.has(entry.target))
          visible.set(entry.target, performance.now() + 600);
        else visible.delete(entry.target);
      }
      flush();
    }, { threshold: 0.5 });
    function reset() {
      clearTimeout(timer);
      observer.disconnect();
      visible.clear();
      if (document.visibilityState === "visible")
        for (const node of cards.keys()) observer.observe(node);
    }
    reset();
    document.addEventListener("visibilitychange", reset);
    return () => {
      document.removeEventListener("visibilitychange", reset);
      clearTimeout(timer);
      observer.disconnect();
      cards.clear();
      visible.clear();
    };
  }, [list, rows, owner, seed, enabled]);
}
