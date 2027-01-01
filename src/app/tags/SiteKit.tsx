"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import { useCatalogState, useSiteCatalog } from "@/features/kits/useSiteCatalog";
import { KitDetail } from "@/features/kits/KitDetail";
import { CatalogStatus } from "@/features/kits/SiteKitLinks";
import { siteVersions } from "@/features/kits/siteListing";
import { createSiteCatalogReader, siteKitDetail } from "@/lib/api/cabinet/modTags";
import { taggedModels, taggedParts, taggedPosts } from "@/lib/api/tagHub";
import { kitUrl } from "@/lib/kitMarket";
import { tagHref, type SiteTag } from "@/lib/siteTags";
import TagResults from "./TagResults";
import s from "./page.module.css";

// 服务端没有浏览器的双站凭据。只有授权目录确认后才查询展柜关系，不能拿裸 ID 读共享资料。
export default function SiteKit({ reference, index, current, tabs }: { reference:string; index:number; current:readonly [string,string]; tabs:readonly (readonly [string,string])[] }) {
  const [catalog] = useState(createSiteCatalogReader);
  const load = useCallback(async () => {
    const detail = await siteKitDetail(reference);
    if (!detail) return null;
    const tag = {kind:"kit",value:reference} as const;
    const result = await (current[0] === "posts" ? taggedPosts(tag,index)
      : current[0] === "parts" ? taggedParts(tag,index,() => import("@/features/modparts/MarketParts"))
      : taggedModels(tag,index)).catch(() => null);
    return { ...detail, result };
  }, [reference, index, current]);
  const state = useCatalogState(load);
  const detail = state.value;
  const kit = detail?.kit;
  const readVersions = useCallback(async () => {
    if (!detail) return;
    const rows = await catalog();
    const index = new Map(rows.map(row => [row.id,row]));
    const records = (items: {id:string}[]) => items.flatMap(row => index.get(row.id) ?? []);
    const { siblings, related } = siteVersions(detail.kit,rows,detail.related);
    return { versions:records(siblings), related:records(related) };
  }, [catalog, detail]);
  const editions = useCatalogState(detail ? readVersions : null);
  return <>
    <TopBar showBack title="本站型号" />
    {kit && detail ? <KitDetail key={reference} id={reference} initial={kit} {...editions.value}>
      <section className={s.root}>
        <Link className="lm-btn lm-btn--soft lm-btn--sm" href={"/publish?kit=" + encodeURIComponent(reference)}>发同款</Link>
        <Link className="lm-btn lm-btn--soft lm-btn--sm" href={kitUrl(reference)}>查看适配改件</Link>
        <nav aria-label="标签内容" className={s.tabs}>
          {tabs.map(([name,label]) => <Link key={name} prefetch={false} replace href={tagHref("kit",reference)+"&tab="+name}
            aria-current={name===current[0] ? "page" : undefined}>{label}</Link>)}
        </nav>
        <h2 className="lm-section-title">关联{current[1]}</h2>
        <TagResults result={detail.result} index={index} base={tagHref("kit", reference)} kind={current[0]} label={current[1]} />
        {editions.failed && <CatalogStatus state={editions} />}
      </section>
    </KitDetail> : <div className={"lm-page " + s.root}>
      {state.loading || state.failed ? <CatalogStatus state={state} /> :
        <p role="status" className={s.empty}>该型号暂不可查看</p>}
    </div>}
  </>;
}

// 仅浏览器持有配对凭据。游客保留原站公开结果，登录后整页重新聚合，两个来源统一分页。
export function FamilyResults({ tag, index, current, children }: {
  tag:SiteTag; index:number; current:readonly [string,string]; children:React.ReactNode;
}) {
  const load = useCallback(() => current[0] === "posts" ? taggedPosts(tag,index)
    : current[0] === "parts" ? taggedParts(tag,index,() => import("@/features/modparts/MarketParts"))
    : taggedModels(tag,index), [tag,index,current]);
  const result = useSiteCatalog(load);
  return result ? <TagResults result={result} index={index} base={tagHref(tag.kind,tag.value)} kind={current[0]} label={current[1]} /> : children;
}

export function PartModels({ id, index }: { id:string; index:number }) {
  const load = useCallback(() => taggedModels({ kind:"part", value:id }, index), [id, index]);
  const result = useSiteCatalog(load);
  if (result === undefined) return <p className={s.empty}>正在加载藏品…</p>;
  if (!result) return <p className={s.empty}>暂不可查看关联藏品</p>;
  return <TagResults result={result} index={index} base={tagHref("part", id)} kind="models" label="藏品" />;
}
