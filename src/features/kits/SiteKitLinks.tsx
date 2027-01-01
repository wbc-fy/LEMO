"use client";

import { useCallback, useMemo, useState } from "react";
import { Card } from "./KitCard";
import { KitHit } from "./KitHit";
import Button from "@/components/ui/Button";
import SectionHeader from "@/components/ui/SectionHeader";
import { useCatalogState } from "./useSiteCatalog";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { KIT_PAGE_SIZE } from "@/lib/api/kits/search";
import { readOrder } from "./KitPrices";
import { orderSite, searchSite, type LibraryQuery } from "./siteListing";
import { profile, tuning, visitsFor } from "@/lib/discovery";
import { savesSearches } from "@/lib/searchPrivacy";
import { sessionUserId } from "@/lib/pocketbase";
import { timeoutSignal } from "@/lib/timeoutSignal";
import type { Taste } from "@/lib/kitDiscovery";
import { listSiteDayQuotes } from "@/lib/api/kits/prices";
import { currentHour } from "@/lib/kitPrices";
import type { ModelFilter } from "@/lib/searchIntent";
import type { Kit } from "@/lib/types";

export function CatalogStatus({state}: {state: Pick<ReturnType<typeof useCatalogState>, "status" | "loading" | "failed" | "retry">}) {
  if (state.loading) return <p className="lm-meta" role="status">正在读取本站型号…</p>;
  if (state.status === "denied") return <p role="status">当前账号暂时无法查看本站型号</p>;
  if (state.failed) return <div role="alert">本站型号暂时无法加载 <Button variant="soft" onClick={state.retry}>重试</Button></div>;
  return null;
}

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

export function useSiteSearch(keyword:string, literal:boolean, filter?:ModelFilter) {
  const [read] = useState(createSiteCatalogReader);
  const load = useCallback(async () => {
    const rows = await read();
    const now = currentHour();
    const quotes = rows.length && filter?.budget ? await listSiteDayQuotes(now) : [];
    return searchSite(rows,keyword,literal,now,filter,quotes);
  }, [filter,keyword,literal,read]);
  return useCatalogState(keyword ? load : null);
}

// 分页只消费已验权的目录快照。图鉴、列表和搜索均使用完整产品的原组件。
export function SiteResults({items,kind,rows,labels,owned,query}: {
  items:{id:string}[]; kind:string; rows:Kit[]; labels?:Map<string,string> | Record<string,string>;
  owned?:Set<string>; query?:LibraryQuery;
}) {
  const [requested, setPage] = useState(1);
  const records = useMemo(() => new Map(rows.map(row => [row.id,row])), [rows]);
  if (!items.length) return null;
  const page = Math.min(requested,Math.ceil(items.length/KIT_PAGE_SIZE));
  const more = page * KIT_PAGE_SIZE < items.length;
  return <section className="lm-search-page__section" aria-label="本站型号">
    <SectionHeader title="本站型号" />
    {kind !== "exact" && <p className="lm-meta">{kind === "similar" ? "本站相近型号" : "本站推荐型号"}</p>}
    <div className={query ? "lm-library-grid" : "lm-search-page__kits"}>
      {items.slice((page-1)*KIT_PAGE_SIZE,page*KIT_PAGE_SIZE).map(({id},i) => {
        const kit = records.get(id);
        if (!kit) return null;
        const label = labels instanceof Map ? labels.get(id) : labels?.[id];
        return query ? <Card key={id} kit={kit} owned={!!owned?.has(id)} priority={i<4}
          dateOrder={query.sort==="new" || query.sort==="old"} trend={query.trend} quote={label} />
          : <KitHit key={id} kit={kit} priority={i<4} detail={label} />;
      })}
    </div>
    <div className="lm-row--between">
      {page > 1 && <Button variant="soft" onClick={() => setPage(page - 1)}>上一页本站型号</Button>}
      {more && <Button variant="soft" onClick={() => setPage(page + 1)}>下一页本站型号</Button>}
    </div>
  </section>;
}
