"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { IconChevronRight } from "@/components/ui/Icons";
import SectionHeader from "@/components/ui/SectionHeader";
import { useSiteCatalog } from "./useSiteCatalog";
import { createSiteCatalogReader, siteKits, type SiteKitSummary } from "@/lib/api/cabinet/modTags";
import { KIT_PAGE_SIZE, brandResults, type KitQuery } from "@/lib/api/kits/search";
import type { Kit } from "@/lib/types";
import { filterCatalog } from "@/lib/api/kits/budget";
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

type LibraryQuery = KitQuery & {line:string;sort:string};
export function SiteKitLibrary({query}:{query:LibraryQuery}) {
  const [load] = useState(createSiteCatalogReader);
  const rows = useSiteCatalog(load);
  return rows ? <LibraryResults key={JSON.stringify(query)} rows={rows} query={query} /> : null;
}

function LibraryResults({query,rows}:{query:LibraryQuery;rows:Kit[]}) {
  const [page, setPage] = useState(1);
  const result = brandResults(rows, {...query,newest:query.sort === "new"}, page);
  if (!result.total) return null;
  return <SiteResults items={result.items.map(k => ({id:k.id,title:k.name}))} page={page}
    more={page * KIT_PAGE_SIZE < result.total} setPage={setPage} />;
}

export function SiteKitSearch({ keyword, filter }: { keyword: string; filter?:ModelFilter }) {
  return filter ? <FilteredSiteKits filter={filter} /> : <SiteKeyword keyword={keyword} />;
}

function FilteredSiteKits({filter}:{filter:ModelFilter}) {
  const [page, setPage] = useState(1);
  const [read] = useState(createSiteCatalogReader);
  const load = useCallback(async () => {
    const now = currentHour();
    const [rows,quotes] = await Promise.all([read(),filter.budget ? listSiteDayQuotes(now) : []]);
    const {ids,labels} = filterCatalog(rows,filter,quotes,now);
    const allowed = new Set(ids);
    const result = brandResults(rows.filter(row => allowed.has(row.id)), {
      keyword:filter.keyword, brand:"", grade:"", scale:"", line:"", literal:true,
    },page);
    const items = result.items.map(k => ({id:k.id,title:[k.name,labels.get(k.id)].filter(Boolean).join(" · ")}));
    return {items, more:page * KIT_PAGE_SIZE < result.total};
  }, [filter, page, read]);
  const result = useSiteCatalog(load);
  if (!result || (!result.items.length && page === 1)) return null;
  return <SiteResults {...result} page={page} setPage={setPage} />;
}

function SiteKeyword({ keyword }: { keyword:string }) {
  const [page, setPage] = useState(1);
  const load = useCallback(async () => ({
    ...await siteKits({ q:keyword, page }), page,
  }), [keyword, page]);
  const result = useSiteCatalog(load);
  if (!result || result.page !== page || (!result.items.length && page === 1)) return null;
  return <SiteResults {...result} setPage={setPage} />;
}

function SiteResults({items,page,more,setPage}:{items:SiteKitSummary[];page:number;more:boolean;setPage:(page:number)=>void}) {
  return <>
    <SiteKitLinks title="本站型号" items={items} />
    <div className="lm-row--between">
      {page > 1 && <Button variant="soft" onClick={() => setPage(page - 1)}>上一页本站型号</Button>}
      {more && <Button variant="soft" onClick={() => setPage(page + 1)}>下一页本站型号</Button>}
    </div>
  </>;
}
