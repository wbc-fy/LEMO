"use client";

import { siteKit } from "@lemo/cabinet/links";
import type { Kit } from "@/lib/types";
import { kitLine } from "@/features/mascot/collectionLines";
import { pocketBuild } from "@/lib/pocketBuild";
import QuoteReview from "./QuoteReview";
import KitPrices from "./KitPrices";
import ProductGallery from "./ProductGallery";
import { kitLines } from "@/lib/kitLines";
import { useKitCover } from "./KitCovers";
import { kitArtSource } from "@/lib/kitArt";
import { productInfo, KitProductInfo } from "./KitProductInfo";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { IconChevronRight } from "@/components/ui/Icons";
import { useCabinetKits } from "@/features/cabinet/useCabinetKits";
import { kitReference, type CatalogNote } from "@/lib/kitReferences";
import { displayKitTitle, kitIntroduction } from "@/lib/kitText";
import { SimilarKits, useSimilarKits } from "./SimilarKits";
import { useVisit } from "@/features/feed/useVisit";
import { kitFeatures } from "@/lib/discovery";
import { kitsByIds } from "@/lib/api/kits/search";
import { KitActions } from "./KitActions";
import ThreadSection from "@/features/feed/ThreadSection";
import KitCommunity from "./KitCommunity";
import { useKitVersions } from "./useKitVersions";
import Button from "@/components/ui/Button";
import { Card } from "./KitCard";


// 直达时流式首屏可能暂留在隐藏容器里。报价和评论依赖浏览器数据，
// 仅在接管后挂载唯一的交互锚点。站内跳转无需等下一次 effect。
const subscribe = () => () => {};

export function KitDetail({ id, entry, initial, related, children }: {
  id: string; entry?: CatalogNote; initial?: Kit;
  related?: {id:string}[]; children?: React.ReactNode;
}) {
  const interactive = useSyncExternalStore(subscribe, () => true, () => false);
  const [fallback, setFallback] = useState<Kit>();
  const row = initial ?? fallback;
  const kit = useMemo(() => {
    if (!row || row.id !== id) return;
    return entry?.title && entry.name === row.name && entry.brand === row.brand && entry.sourceUrl === row.sourceUrl
      ? { ...row, localizedName: entry.title } : row;
  }, [row, entry, id]);
  const similar = useSimilarKits(kit?.id === id ? id : undefined);
  const inspectPrice = useVisit(kit?.id === id ? "kit:"+id : undefined, kit ? kitFeatures(kit) : [], similar?.memory);
  const [message, setMessage] = useState("正在读取资料…");
  const editions = useKitVersions(kit,related);
  const [added, setAdded] = useState(false);
  const owned = useCabinetKits();
  // 本地快照和服务端读取失败时才从客户端补读。详情页已有当前型号的译名。
  useEffect(() => {
    if (initial || siteKit(id)) return;
    let active = true;
    kitsByIds([id], { titles: "none" }).then(([item]) => {
      if (!active) return;
      if (item) setFallback(item);
      else setMessage("未找到这个商品版本");
    }).catch(() => { if (active) setMessage("资料暂时无法加载，请刷新重试"); });
    return () => { active = false; };
  }, [id, initial]);
  const preview = useKitCover(kit);
  const info = preview?.info;
  if (!kit) return <main className="lm-page lm-library">
    {message==="正在读取资料…" && <div className="lm-catalog-loading lm-product-loading" aria-hidden />}
    <p role="status">{message}</p>
  </main>;
  const scale = kit.scale || info?.scale;
  const sku = kit.productNo || info?.sku;
  const categories = kitLines(kit).filter(line=>line!=="其他系列");
  const lines = categories.join(" · ");
  const reference = siteKit(id) ? undefined : kitReference(kit, categories, entry);
  const {facts,sources} = productInfo(kit, info, reference);
  const hasPhoto = !!(kit.imageUrl || kit.photos?.length);
  const hasSource = !!kitArtSource(kit);
  const badges = [kit.productType,kit.grade !== "other" && kit.grade,scale,kit.version && !kit.name.includes(kit.version) && kit.version].filter(Boolean);
  const inCabinet = added || owned.has(id);
  const {variants,others,retry} = editions;
  return <main className="lm-page lm-library lm-product" data-kit-reaction={kitLine(displayKitTitle(kit), scale, kit.grade)}>
    {!pocketBuild && <QuoteReview id={id} name={kit.name} key={"quote:"+id} />}
    <div className="lm-product-layout">
      <div className="lm-product-column">
      <section className="lm-product-summary">
        {(hasPhoto || preview) && <ProductGallery kit={kit} preview={preview} />}
        <header className="lm-product-title" data-kind={kit.productType}>
          <div className="lm-product-maker">
            <strong>{kit.brand || "模型资料库"}</strong>
            <div className="lm-product-shortcuts">
              {inCabinet && <Link href="/cabinet">已入柜 ›</Link>}
              {facts.length > 0 && <a href="#kit-spec">产品参数 <IconChevronRight size={14} /></a>}
            </div>
          </div>
          <h1>{displayKitTitle(kit)}</h1>
          {!!badges.length && <div className="lm-product-badges">{badges.map((b,i) => <span key={i}>{b}</span>)}</div>}
          {sku && !kit.name.includes(sku) && <small>品番　{sku}</small>}
          {(info?.size || info?.material || info?.contents) && <dl className="lm-kit-highlights">
            {info.size && <div><dt>尺寸</dt><dd>{info.size}</dd></div>}
            {info.material && <div><dt>材质</dt><dd>{info.material}</dd></div>}
            {info.contents && <div><dt>内含</dt><dd>{info.contents}</dd></div>}
          </dl>}
        </header>
        {!hasPhoto && !preview && hasSource && <ProductGallery kit={kit} />}
        <p className="lm-product-intro">{reference?.specific ? reference.text : kitIntroduction(kit, lines, info)}</p>
        <KitActions key={kit.id} kit={kit} owned={inCabinet} onAdded={() => setAdded(true)} />
      </section>
      {!pocketBuild && <KitCommunity kit={kit}>{children}</KitCommunity>}
      </div>
      <div className="lm-product-column">
      {pocketBuild ? <p id="kit-buy" className="lm-product-panel lm-prices">本机离线使用，实时报价和评论请在乐模网站查看。</p> : interactive ? <KitPrices id={id} key={id} onInspect={inspectPrice} /> :
        <p className="lm-product-panel lm-prices" role="status">正在加载报价…</p>}
      <KitProductInfo kit={kit} facts={facts} sources={sources} />
      </div>
    </div>
    {!pocketBuild && interactive && <ThreadSection key={kit.id} target="kit" postId={kit.id} />}
    {retry && <p role="status">部分关联型号暂时无法加载 <Button variant="soft" onClick={retry}>重试</Button></p>}
    {!!variants.length && <section><h2>同机体的其他版本</h2>
      <div className="lm-library-grid">{variants.map(k => <Card key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    </section>}
    {!!others.length && <section aria-label="相关型号"><h2>相关型号</h2>
      <div className="lm-library-grid">{others.map(k => <Card key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    </section>}
    {/* 相似款可能晚于正文加载，放在末尾，避免挤动已定位的评论和购买入口。 */}
    <SimilarKits key={id} items={similar?.items} retry={similar?.retry} />
  </main>;
}
