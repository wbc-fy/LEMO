"use client";

import { useMemo, useState } from "react";
import { Card } from "./KitCard";
import { KitHit } from "./KitHit";
import Button from "@/components/ui/Button";
import SectionHeader from "@/components/ui/SectionHeader";
import { KIT_PAGE_SIZE } from "@/lib/api/kits/search";
import type { Kit } from "@/lib/types";

import type { LibraryQuery } from "./siteListing";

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
