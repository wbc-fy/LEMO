"use client";

import { useCallback, useMemo, useState } from "react";
import { useCatalogState } from "./useSiteCatalog";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { readOrder } from "./KitPrices";
import { orderSite, type LibraryQuery } from "./siteListing";
import { profile, tuning, visitsFor } from "@/lib/discovery";
import { savesSearches } from "@/lib/searchPrivacy";
import { sessionUserId } from "@/lib/pocketbase";
import { timeoutSignal } from "@/lib/timeoutSignal";
import type { Taste } from "@/lib/kitDiscovery";
import { listSiteDayQuotes } from "@/lib/api/kits/prices";

export async function readTrends(path:string, signal:AbortSignal) {
  const res = await fetch(path,{signal});
  if (!res.ok) throw Error("热门趋势暂不可用");
  const ids: string[] = await res.json();
  if (!Array.isArray(ids) || !ids.every(id=>typeof id==="string" && /^[a-z0-9]{15}$/.test(id))) throw Error("热门趋势无效");
  return ids;
}

export function useSiteLibrary({query,watch,owned,seed,enabled}:{query:LibraryQuery;enabled:boolean;seed:{current:number}} & Pick<Taste,"watch"|"owned">) {
  const [read] = useState(createSiteCatalogReader);
  const pricing = query.sort === "low" || query.sort === "high";
  const load = useCallback(async () => {
    const rows = await read();
    if (!rows.length) return;
    // 共享目录与本站采价名单各自独立，即使裸编号相同也不可互借热度。
    const [prices,trends] = await Promise.all([
      pricing ? readOrder(listSiteDayQuotes) : undefined,
      query.trend ? readTrends("/api/kits/trends",timeoutSignal(15000)).then(ids=>ids.map(id=>"kit:"+id)).catch(()=>null) : undefined,
    ]);
    const visits = savesSearches() ? visitsFor(sessionUserId()) : [];
    const now = Date.now();
    const taste = {seed:seed.current,visits,now,interests:profile(visits,now),interestWeight:tuning().interest};
    return {rows,prices,trends,taste};
  },[read,pricing,query.trend,seed]);
  const catalog = useCatalogState(enabled ? load : null);
  const result = catalog.value;
  const sorted = useMemo(() => result && result.trends !== null
    ? orderSite(result.rows,query,{...result.taste,watch,owned},result.prices,result.trends) : null,
    [result,query,watch,owned]);
  return {sorted,catalog,trendMissing:result?.trends === null};
}
