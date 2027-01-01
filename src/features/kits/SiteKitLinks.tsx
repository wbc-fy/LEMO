"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { IconChevronRight } from "@/components/ui/Icons";
import SectionHeader from "@/components/ui/SectionHeader";
import { useSiteCatalog } from "./useSiteCatalog";
import { createSiteCatalogReader, type SiteKitSummary } from "@/lib/api/cabinet/modTags";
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
import { tagHref } from "@/lib/siteTags";

export function SiteKitLinks({ title, items }: { title:string; items:SiteKitSummary[] }) {
  if (!items.length) return null;
  return <section className="lm-search-page__section" aria-label={title}>
    <SectionHeader title={title} />
    {items.map(item => <Link className="lm-list-item" key={item.id} href={tagHref("kit", item.id)} prefetch={false}>
      <span className="lm-ellipsis-2">{item.title}</span><IconChevronRight size={16} />
    </Link>)}
  </section>;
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
    if (!rows.length) return null;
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
  const result = useSiteCatalog(enabled ? load : null);
  const sorted = useMemo(() => result && result.trends !== null
    ? orderSite(result.rows,query,{...result.taste,watch,owned},result.prices,result.trends) : null,
    [result,query,watch,owned]);
  return {sorted,trendMissing:result?.trends === null};
}

export function useSiteSearch(keyword:string, literal:boolean, filter?:ModelFilter) {
  const [read] = useState(createSiteCatalogReader);
  const load = useCallback(async () => {
    const rows = await read();
    const now = currentHour();
    const quotes = rows.length && filter?.budget ? await listSiteDayQuotes(now) : [];
    return searchSite(rows,keyword,literal,now,filter,quotes);
  }, [filter,keyword,literal,read]);
  return useSiteCatalog(keyword ? load : null);
}

export function SiteResults({items,kind}:ReturnType<typeof searchSite>) {
  const [requested, setPage] = useState(1);
  if (!items.length) return null;
  const page = Math.min(requested,Math.ceil(items.length/KIT_PAGE_SIZE));
  const more = page * KIT_PAGE_SIZE < items.length;
  return <>
    {kind !== "exact" && <p className="lm-meta">{kind === "similar" ? "本站相近型号" : "本站推荐型号"}</p>}
    <SiteKitLinks title="本站型号" items={items.slice((page-1)*KIT_PAGE_SIZE,page*KIT_PAGE_SIZE)} />
    <div className="lm-row--between">
      {page > 1 && <Button variant="soft" onClick={() => setPage(page - 1)}>上一页本站型号</Button>}
      {more && <Button variant="soft" onClick={() => setPage(page + 1)}>下一页本站型号</Button>}
    </div>
  </>;
}
