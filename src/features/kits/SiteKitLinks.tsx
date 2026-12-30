"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { IconChevronRight } from "@/components/ui/Icons";
import SectionHeader from "@/components/ui/SectionHeader";
import { useSiteCatalog } from "./useSiteCatalog";
import { siteKits, type SiteKitSummary } from "@/lib/api/cabinet/modTags";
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

export function SiteKitSearch({ keyword }: { keyword: string }) {
  const [page, setPage] = useState(1);
  const load = useCallback(async () => ({
    ...await siteKits({ q:keyword, page }), page,
  }), [keyword, page]);
  const result = useSiteCatalog(load);
  if (!result || result.page !== page || (!result.items.length && page === 1)) return null;
  return <>
    <SiteKitLinks title="本站型号" items={result.items} />
    <div className="lm-row--between">
      {page > 1 && <Button variant="soft" onClick={() => setPage(page - 1)}>上一页本站型号</Button>}
      {result.more && <Button variant="soft" onClick={() => setPage(page + 1)}>下一页本站型号</Button>}
    </div>
  </>;
}
