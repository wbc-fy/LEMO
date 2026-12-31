"use client";

import { useEffect, useRef, useState } from "react";
import ReviewImage from "@/components/ui/ReviewImage";
import { listCover } from "@/lib/listCover";
import dynamic from "next/dynamic";
import { IconGallery } from "@/components/ui/Icons";
import Link from "next/link";
import ClaimLink from "@/features/copyright/ClaimLink";
import { kitArtSource } from "@/lib/kitArt";
import type { KitPreview } from "@/lib/kitPreviews";
import type { Kit } from "@/lib/types";

const Lightbox = dynamic(() => import("@/components/ui/Lightbox"), { ssr: false });

export default function ProductGallery({ kit, preview }: { kit: Kit; preview?: KitPreview }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const touch = useRef<{ x:number; y:number } | null>(null);
  const source = kitArtSource(kit);
  const photos = kit.photos?.length ? kit.photos : kit.imageUrl
    ? [{url:kit.imageUrl, urlLg:kit.imageUrl, urlFull:kit.imageUrl}] : preview
      ? [preview.image,...(preview.gallery ?? [])].map(image => ({url:listCover(image),urlLg:image,urlFull:image}))
      : [];
  const mark = !kit.photos?.length && !kit.imageUrl && preview?.mark;
  const label = mark === "local" ? "乐模 · 本机预览" : "乐模";
  const usable = photos.filter(p => !failed.includes(p.urlLg));
  const current = Math.min(index, Math.max(0, usable.length - 1));
  const main = usable[current];
  const strip = useRef<HTMLDivElement>(null);
  const lastSwipe = useRef(-Infinity);
  function step(delta: number) {
    if (usable.length > 1) setIndex((current + delta + usable.length) % usable.length);
  }
  useEffect(() => {
    const track = strip.current;
    const selected = track?.children[current] as HTMLElement | undefined;
    if (track && selected && track.scrollWidth > track.clientWidth) {
      track.scrollLeft += selected.getBoundingClientRect().left - track.getBoundingClientRect().left
        - (track.clientWidth - selected.offsetWidth) / 2;
    }
  }, [current]);
  const credit = source && (!preview && photos.length ? "图片署名 · " : preview && source.official ? "官方发布 · " : "图源 · ") + source.credit;

  return <div className="lm-product-gallery">
    {main && <>
      <button className="lm-product-image" data-official={!!mark} type="button" aria-label="查看产品原图"
        onKeyDown={e => {
          if (e.key === "ArrowLeft") step(-1);
          if (e.key === "ArrowRight") step(1);
        }}
        onPointerDown={e => { touch.current = e.pointerType === "touch" && e.isPrimary ? {x:e.clientX, y:e.clientY} : null; }}
        onPointerCancel={() => { touch.current = null; }}
        onPointerUp={e => {
          const start = touch.current;
          touch.current = null;
          if (!start || usable.length < 2) return;
          const dx = e.clientX - start.x;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - start.y) * 1.5) {
            lastSwipe.current = performance.now();
            step(dx < 0 ? 1 : -1);
          }
        }}
        onClick={e => { if (!e.detail || performance.now() - lastSwipe.current > 250) setOpen(true); }}>
        <ReviewImage referrerPolicy="no-referrer" fetchPriority="high" decoding="async" src={main.urlLg} alt={kit.name} onError={() => setFailed(old => [...old,main.urlLg])} />
        {mark && <small className="lm-kit-mark">{label}</small>}
        <span><IconGallery size={16} />{current+1} / {usable.length}</span>
      </button>
      {usable.length > 1 && <div ref={strip} className="lm-product-thumbs">
        {usable.map((p,i) => <button key={p.urlFull} type="button" aria-label={"查看第 " + (i+1) + " 张产品图"}
          aria-pressed={current === i} onClick={() => setIndex(i)}>
          <ReviewImage referrerPolicy="no-referrer" src={p.url} alt="" loading="lazy" />
        </button>)}
      </div>}
      {open && <Lightbox open onClose={() => setOpen(false)} images={usable.map(p => p.urlFull)}
        index={current} onIndexChange={setIndex} alt={kit.name} watermark={mark ? label : undefined} />}
    </>}
    {!main && photos.length > 0 && <button className="lm-library-entry" type="button"
      onClick={() => { setIndex(0); setFailed([]); }}>图片加载失败，点击重试</button>}
    {preview && <a className="lm-product-source" href={preview.page} target="_blank" rel="noopener noreferrer">
      <span>{mark ? "厂商图 · " : "图源 · "}{preview.site}</span><strong>{mark ? "厂商官网" : "查看出处"} ↗</strong>
    </a>}
    {source && (!preview || source.href !== preview.page) && (source.href ?
      <a className="lm-product-source" href={source.href} target="_blank" rel="noopener noreferrer" aria-label={credit + " ↗"}>
        <IconGallery size={18} />
        <span>{credit}</span>
        <strong>{!preview && photos.length ? "查看出处" : source.href.startsWith("https://www.bilibili.com/video/") ? "查看官方视频" : source.official ? "查看官图" : "查看图集"} ↗</strong>
      </a> : <p className="lm-meta">{credit}</p>)}
    {!!photos.length && <div className="lm-kit-rights">
      {mark && <small>图片版权归原权利人所有，乐模标识仅标明收录平台。</small>}
      <Link className="lm-product-link" href="/copyright/rules#kit-images">图片版权说明</Link>
      <ClaimLink kind="kits" target={kit.id} />
    </div>}
  </div>;
}
