"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useVisit } from "@/features/feed/useVisit";
import { kitFeatures } from "@/lib/discovery";
import ThreadSection from "@/features/feed/ThreadSection";
import TopBar from "@/components/ui/TopBar";
import { useSiteCatalog } from "@/features/kits/useSiteCatalog";
import { useCabinetKits } from "@/features/modparts/KitMarket";
import { KitProductInfo, productInfo } from "@/features/kits/KitProductInfo";
import KitPrices from "@/features/kits/KitPrices";
import { KitActions } from "@/features/kits/KitActions";
import ProductGallery from "@/features/kits/ProductGallery";
import { SiteKitLinks } from "@/features/kits/SiteKitLinks";
import KitCommunity from "@/features/kits/KitCommunity";
import QuoteReview from "@/features/kits/QuoteReview";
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
    const rows = detail.kit.machineCode ? await catalog().catch(() => []) : [];
    return { ...detail, ...siteVersions(detail.kit,rows,detail.related), result };
  }, [reference, index, current, catalog]);
  const detail = useSiteCatalog(load);
  const kit = detail?.kit;
  const owned = useCabinetKits();
  const inspectPrice = useVisit(kit ? "kit:"+kit.id : undefined,kit ? kitFeatures(kit) : []);
  return <>
    <TopBar showBack title="本站型号" />
    <div className={"lm-page " + s.root}>
      {kit && detail ? <>
        <QuoteReview key={kit.id} id={kit.id} name={kit.name} />
        <header className={s.heading}>
          <small>本站型号</small>
          <h1>{kit.title}</h1>
          <p className="lm-meta">{[kit.brand, kit.productNo, kit.productType, kit.grade, kit.scale].filter(Boolean).join(" · ")}</p>
        </header>
        {kit.photos.length > 0 && <ProductGallery kit={{...kit,id:kit.id.slice(4)}} />}
        {kit.intro && <p>{kit.intro}</p>}
        <KitActions key={kit.id} kit={kit} owned={owned.has(reference)} />
        <Link className="lm-btn lm-btn--soft lm-btn--sm" href={"/publish?kit=" + encodeURIComponent(reference)}>发同款</Link>
        <Link className="lm-btn lm-btn--soft lm-btn--sm" href={kitUrl(reference)}>查看适配改件</Link>
        <nav aria-label="标签内容" className={s.tabs}>
          {tabs.map(([name,label]) => <Link key={name} prefetch={false} replace href={tagHref("kit",reference)+"&tab="+name}
            aria-current={name===current[0] ? "page" : undefined}>{label}</Link>)}
        </nav>
        <h2 className="lm-section-title">关联{current[1]}</h2>
        <TagResults result={detail.result} index={index} base={tagHref("kit", reference)} kind={current[0]} label={current[1]} />
        <div className="lm-library lm-product">
          <KitCommunity key={"community:" + reference} kit={kit} />
          <KitPrices key={reference} id={reference} onInspect={inspectPrice} />
          <KitProductInfo kit={kit} {...productInfo(kit)} />
        </div>
        <SiteKitLinks title="同机体的其他版本" items={detail.siblings} />
        <SiteKitLinks title="相关型号" items={detail.related} />
        <ThreadSection key={reference} target="kit" postId={reference} />
      </> : <p role="status" className={s.empty}>{detail === undefined ? "正在加载型号…" : "该型号暂不可查看"}</p>}
    </div>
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
