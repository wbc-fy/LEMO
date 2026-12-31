"use client";

import { useEffect, useState } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { watchSite } from "@/lib/api/core/site-refresh";

// 复用双站验票与前台刷新。换号或同号重签时先撤下旧结果，旧请求不得回填。
export function useSiteCatalog<T>(load: (() => Promise<T>) | null) {
  const [result, setResult] = useState<{ load: typeof load; value: T | null | undefined }>();
  useEffect(() => {
    if (!load) return;
    const setValue = (value: T | null | undefined) => setResult({load, value});
    let stop: (() => void) | undefined;
    const start = () => {
      stop?.();
      if (!sessionUserId()) { setValue(null); return; }
      setValue(undefined);
      stop = watchSite(async current => {
        try {
          const next = await load();
          if (current()) setValue(next);
        } catch (err) {
          if (current()) setValue(null);
          throw err;
        }
      });
    };
    const off = pb().authStore.onChange(start);
    start();
    return () => { off(); stop?.(); };
  }, [load]);
  return load && result?.load === load ? result.value : undefined;
}
