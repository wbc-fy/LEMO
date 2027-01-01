"use client";

import { useMemo, useState } from "react";
import { useCatalogState } from "./useSiteCatalog";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { readOrder } from "./KitPrices";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { listSiteDayQuotes } from "@/lib/api/kits/prices";

export async function readTrends(path:string, signal:AbortSignal) {
  const res = await fetch(path,{signal});
  if (!res.ok) throw Error("热门趋势暂不可用");
  const ids: string[] = await res.json();
  if (!Array.isArray(ids) || !ids.every(id=>typeof id==="string" && /^[a-z0-9]{15}$/.test(id))) throw Error("热门趋势无效");
  return ids;
}

// 此层只读取本站授权数据，不单独决定排序、筛选或分页。
export function useSiteLibrary(enabled: boolean, priceWindow: number, retry: number) {
  const [read] = useState(createSiteCatalogReader);
  const load = useMemo(() => {
    let previous: Awaited<ReturnType<typeof snapshot>> | undefined;
    async function snapshot() {
      const rows = await read();
      if (!rows.length) return {rows, trends: [] as string[], prices: undefined};
      const [prices,trends] = await Promise.all([
        priceWindow ? readOrder(listSiteDayQuotes).catch(() => null) : undefined,
        readTrends("/api/kits/trends",timeoutSignal(6000)).then(ids => {
          const visible = new Set(rows.map(row => row.id));
          return ids.map(id=>"kit:"+id).filter(id=>visible.has(id));
        }).catch(()=>null),
      ]);
      return {rows,prices,trends};
    }
    return async () => {
      const next = await snapshot();
      if (previous && previous.rows === next.rows && previous.trends?.join() === next.trends?.join() &&
          JSON.stringify(previous.prices) === JSON.stringify(next.prices)) return previous;
      return previous = next;
    };
  },[read,priceWindow,retry]);
  return useCatalogState(enabled ? load : null);
}
