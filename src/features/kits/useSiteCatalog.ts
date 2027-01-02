"use client";

import { useCallback, useEffect, useState } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { createSiteCatalogReader } from "@/lib/api/kits/catalog";
import { watchSite } from "@/lib/api/core/site-refresh";

// 每个使用方只保留本次挂载的目录快照，重签后由读取器丢弃旧版本。
export function useCatalogReader() {
  return useState(createSiteCatalogReader)[0];
}

type Status = "disabled" | "loading" | "unauthorized" | "denied" | "failed" | "ready";

// 成功的空集合才是空结果。换号、重签、重试和请求失败时不显示上一次的私有数据。
export function useCatalogState<T>(load: (() => Promise<T>) | null) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const [result, setResult] = useState<{ load: typeof load; attempt: number; status: Status; value?: T | null }>();
  useEffect(() => {
    if (!load) return;
    const publish = (status: Status, value?: T | null) => setResult({load, attempt, status, value});
    let stop: (() => void) | undefined;
    const start = () => {
      stop?.();
      if (!sessionUserId()) { publish("unauthorized", null); return; }
      publish(navigator.onLine ? "loading" : "failed");
      stop = watchSite(async current => {
        try {
          const next = await load();
          if (current()) publish("ready", next);
        } catch (err) {
          const code = (err as { status?: number } | null)?.status;
          if (current()) publish(code === 401 || code === 403 ? "denied" : "failed", null);
          throw err;
        }
      });
    };
    const off = pb().authStore.onChange(start);
    start();
    return () => { off(); stop?.(); };
  }, [load, attempt]);
  const active = load && result?.load === load && result.attempt === attempt ? result : undefined;
  const status: Status = !load ? "disabled" : active?.status ?? "loading";
  return { status, retry, value: active?.value, failed: status === "failed" || status === "denied", loading: status === "loading" };
}

// 简单消费端仍沿用 undefined（未完成）与 null（不可读）的契约。
export function useSiteCatalog<T>(load: (() => Promise<T>) | null) {
  const state = useCatalogState(load);
  return state.failed ? null : state.value;
}
