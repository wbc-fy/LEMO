"use client";

import { useState } from "react";
import Lightbox from "@/components/ui/Lightbox";
import { IconGallery } from "@/components/ui/Icons";
import { kitArtSource } from "@/lib/kitArt";
import type { KitPreview } from "@/lib/kitPreviews";
import type { Kit } from "@/lib/types";

export default function ProductGallery({ kit, preview }: { kit: Kit; preview?: KitPreview }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const source = kitArtSource(kit);
  const photos = kit.photos?.length ? kit.photos : kit.imageUrl
    ? [{url:kit.imageUrl, urlLg:kit.imageUrl, urlFull:kit.imageUrl}] : [];
  const usable = photos.filter(p => !failed.includes(p.urlLg));
  const current = Math.min(index, Math.max(0, usable.length - 1));
  const main = usable[current];
  const credit = source && (photos.length ? "图片署名 · " : preview && source.official ? "官方发布 · " : "图源 · ") + source.credit;

  return <div className="lm-product-gallery">
    {!photos.length && preview && !failed.includes(preview.image) &&
      <a className="lm-product-preview" href={preview.page} target="_blank" rel="noopener noreferrer">
        <img decoding="async" fetchPriority="high" src={preview.image} alt={kit.name} onError={() => setFailed([preview.image])} />
        <small>封面来源 · {preview.site} ↗</small>
      </a>}
    {!photos.length && preview && failed.includes(preview.image) &&
      <a className="lm-product-source" href={preview.page} target="_blank" rel="noopener noreferrer">
        <span>图片加载失败 · {preview.site}</span><strong>查看出处 ↗</strong>
      </a>}
    {main && <>
      <button className="lm-product-image" type="button" aria-label="查看产品原图" onClick={() => setOpen(true)}>
        <img src={main.urlLg} alt={kit.name} onError={() => setFailed(old => [...old,main.urlLg])} />
        <span><IconGallery size={16} />{current+1} / {usable.length}</span>
      </button>
      {usable.length > 1 && <div className="lm-product-thumbs">
        {usable.map((p,i) => <button key={p.urlFull} type="button" aria-label={"查看第 " + (i+1) + " 张产品图"}
          aria-pressed={current === i} onClick={() => setIndex(i)}>
          <img src={p.url} alt="" loading="lazy" />
        </button>)}
      </div>}
      <Lightbox open={open} onClose={() => setOpen(false)} images={usable.map(p => p.urlFull)}
        index={current} onIndexChange={setIndex} alt={kit.name} />
    </>}
    {!main && photos.length > 0 && <button className="lm-library-entry" type="button"
      onClick={() => { setIndex(0); setFailed([]); }}>图片加载失败，点击重试</button>}
    {source && (!preview || source.href !== preview.page) && (source.href ?
      <a className="lm-product-source" href={source.href} target="_blank" rel="noopener noreferrer" aria-label={credit + " ↗"}>
        <IconGallery size={18} />
        <span>{credit}</span>
        <strong>{photos.length ? "查看出处" : source.href.startsWith("https://www.bilibili.com/video/") ? "查看官方视频" : source.official ? "查看官图" : "查看图集"} ↗</strong>
      </a> : <p className="lm-meta">{credit}</p>)}
  </div>;
}
