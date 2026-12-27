"use client";

import type { Kit } from "@/lib/types";
import { kitLine } from "@/features/mascot/collectionLines";
import QuoteReview from "./QuoteReview";
import KitPrices from "./KitPrices";
import ProductGallery from "./ProductGallery";
import { kitLines } from "@/lib/kitLines";
import { useKitCover } from "./KitCovers";
import { kitArtSource } from "@/lib/kitArt";
import { purchase } from "@/lib/kitProduct";
import { copyText } from "@/lib/utils";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Button from "@/components/ui/Button";
import { IconSearch, IconChevronRight, IconPlus } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import dynamic from "next/dynamic";
import { useCabinetKits } from "@/features/modparts/KitMarket";
import { kitReference, type CatalogNote } from "@/lib/kitReferences";
import { displayKitTitle, kitIntroduction } from "@/lib/kitText";
import { SimilarKits, useSimilarKits } from "./SimilarKits";
import { useVisit } from "@/features/feed/useVisit";
import { kitFeatures } from "@/lib/discovery";
import { kitsByIds, searchKits } from "@/lib/api/modparts/kitSearch";
import { WishButton } from "./WatchActions";
import ThreadSection from "@/features/feed/ThreadSection";
import KitCommunity from "./KitCommunity";
import { Card } from "./KitCard";

const AddItemSheet = dynamic(() => import("@/features/cabinet/AddItemSheet"), { ssr: false });

// 直达时流式首屏可能暂留在隐藏容器里。报价和评论依赖浏览器数据，
// 仅在接管后挂载唯一的交互锚点。站内跳转无需等下一次 effect。
const subscribe = () => () => {};

export function KitDetail({ id, entry, initial }: { id: string; entry?: CatalogNote; initial?: Kit }) {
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
  const [siblings, setSiblings] = useState<Kit[]>([]);
  const [open, setOpen] = useState(false);
  const [copied,setCopied] = useState("");
  const [added, setAdded] = useState(false);
  const { user, ready } = useAuth();
  const owned = useCabinetKits();
  // 本地快照和服务端读取失败时才从客户端补读。详情页已有当前型号的译名。
  useEffect(() => {
    if (initial) return;
    let active = true;
    kitsByIds([id], { titles: "none" }).then(([item]) => {
      if (!active) return;
      if (item) setFallback(item);
      else setMessage("未找到这个商品版本");
    }).catch(() => { if (active) setMessage("资料暂时无法加载，请刷新重试"); });
    return () => { active = false; };
  }, [id, initial]);
  useEffect(() => {
    if (!kit?.machineCode) return;
    let active = true;
    void searchKits({ keyword: "", brand: "", grade: "", scale: "", machineCode: kit.machineCode }, 1)
      .then(r => { if (active) setSiblings(r.items.filter(k => k.id !== id)); }).catch(() => {});
    return () => { active = false; };
  }, [id, kit?.machineCode]);
  const preview = useKitCover(kit);
  const info = preview?.info;
  if (!kit) return <main className="lm-page lm-library">
    {message==="正在读取资料…" && <div className="lm-catalog-loading lm-product-loading" aria-hidden />}
    <p role="status">{message}</p>
  </main>;
  const buy = purchase(kit);
  const scale = kit.scale || info?.scale;
  const sku = kit.productNo || info?.sku;
  const categories = kitLines(kit).filter(line=>line!=="其他系列");
  const lines = categories.join(" · ");
  const reference = kitReference(kit, categories, entry);
  const facts = [
    ["厂商",kit.brand], ["产品线",lines], ["作品系列", info?.series !== lines ? info?.series : ""], ["产品类型",kit.productType], ["比例",scale], ["成品尺寸",info?.size], ["材质",info?.material], ["制作规格",info?.finish], ["套装内容",info?.contents], ["原型师",info?.sculptor], ["适用年龄",info?.age], ["等级",kit.grade === "other" ? "" : kit.grade],
    ["机体编号", kit.machineCode], ["商品版本",kit.version], ["厂商品番",sku],
    ["包装条码", kit.jan], ["其他包装条码", kit.extraBarcodes], ["发售日", kit.releaseDate || info?.date], ["厂商标价", kit.priceJpy ? "" : info?.price],
    ["日本含税标价", kit.priceJpy ? Number(kit.priceJpy).toLocaleString("zh-CN") + " 日元" : ""],
    ["背景资料", reference && !reference.specific ? reference.text : ""],
    ["别名",kit.aliases],
  ].filter(([,v]) => v);
  const artPage = kitArtSource(kit)?.href;
  const sources = [["商品资料来源",kit.sourceUrl === artPage || kit.sourceUrl === reference?.url ? "" : kit.sourceUrl],["官方说明书",kit.manualUrl],["条码参考",kit.janUrl]];
  if (reference) sources.unshift([reference.label, reference.url]);
  const hasPhoto = !!(kit.imageUrl || kit.photos?.length);
  const hasSource = !!kitArtSource(kit);
  const badges = [kit.productType,kit.grade !== "other" && kit.grade,scale,kit.version && !kit.name.includes(kit.version) && kit.version].filter(Boolean);
  const inCabinet = added || owned.has(id);
  return <main className="lm-page lm-library lm-product" data-kit-reaction={kitLine(displayKitTitle(kit), scale, kit.grade)}>
    <QuoteReview id={id} name={kit.name} key={"quote:"+id} />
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
        <WishButton kit={kit} />
        <div className="lm-library-actions">
          {ready && !user ? <Link className="lm-btn lm-btn--primary" href={"/login?returnTo=/kits/"+id}>登录后入柜</Link> :
            <Button disabled={!ready} icon={<IconPlus size={17} />} onClick={() => setOpen(true)}>{inCabinet ? "再入一盒" : "加入展柜"}</Button>}
          <a className="lm-btn lm-btn--soft" href="#kit-buy">购买渠道</a>
          <a className="lm-btn lm-btn--soft lm-product-discuss" href="#lm-comments">参与评论</a>
        </div>
        {added && <Link role="status" href="/cabinet" className="lm-library-entry">已保存，查看展柜 →</Link>}
      </section>
      <KitCommunity kit={kit} />
      </div>
      <div className="lm-product-column">
      {interactive ? <KitPrices id={id} key={id} onInspect={inspectPrice} /> :
        <p className="lm-product-panel lm-prices" role="status">正在加载报价…</p>}
      <section id="kit-buy" className="lm-library-buy" tabIndex={-1}>
        <div className="lm-library-head">
          <h2>购买渠道</h2>
          <button type="button" className="lm-product-link" onClick={async () => setCopied(await copyText(buy.keyword) ? "已复制" : "请手动复制")}>
            <span aria-live="polite">{copied || "复制搜索词"}</span>
          </button>
        </div>
        <p>{buy.keyword}</p>
        <a className="lm-btn lm-btn--secondary" href={buy.href} target="_blank" rel="noopener noreferrer">
          <IconSearch size={17} />{buy.direct ? "查看拼多多商品 ↗" : "去拼多多搜同款 ↗"}
        </a>
        <div className="lm-prices-tabs">
          <a href={"https://s.taobao.com/search?q="+encodeURIComponent(buy.keyword)} target="_blank" rel="noopener noreferrer">淘宝搜同款 ↗</a>
          <a href={"https://search.jd.com/Search?keyword="+encodeURIComponent(buy.keyword)} target="_blank" rel="noopener noreferrer">京东搜同款 ↗</a>
        </div>
        <span className="lm-meta">下单前请核对版本、配件和预售状态。</span>
      </section>
      {(facts.length > 0 || sources.some(([,url]) => url)) && <section id="kit-spec" className="lm-product-panel lm-product-spec">
        <h2>产品参数</h2>
        <dl className="lm-library-facts">
          {facts.map(([key,v]) => <div key={key}><dt>{key}</dt><dd>{v}</dd></div>)}
        </dl>
        {kit.jan && <p className="lm-meta">再版包装的条码可能不同。{kit.priceJpy && "日本官网标价仅供参考。"}</p>}
        <div className="lm-library-sources">
          {sources.map(([label,url]) => url?.startsWith("https://") && <a key={label} href={url} rel="noopener noreferrer" target="_blank">{label} ↗</a>)}
        </div>
      </section>}
      </div>
    </div>
    {interactive && <ThreadSection key={kit.id} target="kit" postId={kit.id} />}
    {!!siblings.length && <section><h2>同机体的其他版本</h2>
      <div className="lm-library-grid">{siblings.map(k => <Card key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    </section>}
    {/* 相似款可能晚于正文加载，放在末尾，避免挤动已定位的评论和购买入口。 */}
    <SimilarKits key={id} items={similar?.items} />
    {user && open && <AddItemSheet open ownerId={user.id} author={user.name} initialKit={kit} onAdded={() => setAdded(true)} onClose={() => setOpen(false)} />}
  </main>;
}
