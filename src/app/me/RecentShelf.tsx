"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Cover from "@/components/ui/Cover";
import { IconChevronRight, IconPlus } from "@/components/ui/Icons";
import { getOwnedModelsPage } from "@/lib/api/cabinet";
import type { OwnedModel } from "@/lib/types";

export default function RecentShelf({ownerId,handle}:{ownerId:string;handle:string}) {
  const [items,setItems] = useState<OwnedModel[] | null>();
  useEffect(()=>{
    let active=true;
    setItems(undefined);
    void getOwnedModelsPage(ownerId,1,3).then(page=>{
      if (!active) return;
      // 离线模式返回全量合并结果，不能假定记录已按入柜日期排列。
      const rows = page.paged ? page.items : [...page.items].sort((a,b)=>b.addedAt.localeCompare(a.addedAt));
      setItems(rows.slice(0,3));
    }).catch(()=>{ if (active) setItems(null); });
    return ()=>{active=false;};
  },[ownerId]);

  return <section className="lm-me__shelf" aria-label="最近入柜">
    <header className="lm-me__creator-head">
      <h2>最近入柜</h2>
      <Link className="lm-me__public-link" href={"/u/"+encodeURIComponent(handle)+"/cabinet"}>
        查看公开展柜 <IconChevronRight size={14} />
      </Link>
    </header>
    {items === null ? <Link href="/cabinet" className="lm-me__add">加载失败，前往展柜重试</Link> : !items ? <div className="lm-me__tiles" aria-label="加载藏品" role="status">
      {[1,2,3].map(i=><div key={i}><div className="lm-skel" /><span className="lm-ellipsis-1" aria-hidden>　</span></div>)}
    </div> : items.length ? <div className="lm-me__tiles">
      {items.map(model=><Link key={model.id} href={"/cabinet#item="+encodeURIComponent(model.id)}>
        <Cover cover={model.cover} ratio="1-1" artSize={28} rounded />
        <span className="lm-ellipsis-1">{model.modelName}</span>
      </Link>)}
    </div> : <Link href="/cabinet#add" className="lm-me__add">
      <IconPlus size={20} />添加藏品
    </Link>}
  </section>;
}
