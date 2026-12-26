"use client";

/**
 * 藏品媒体（指南 11 概念图版式）
 * - 主图是横向轮播（scroll-snap）+ 圆点指示；点任意一张进 Lightbox
 * - 列表只加载缩略图（url）；原图（urlFull）只在点开灯箱时才请求
 * - 无图时退回 Cover 渐变占位（中性占位，不破图）
 */
import { useAlbumLead } from "./AlbumLead";
import { useRef, useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle, ModelPhoto } from "@/lib/types";

export default function CollectibleMedia({
  cover,
  photos: original,
  title,
}: {
  cover: CoverStyle;
  photos: ModelPhoto[];
  title: string;
}) {
  const lead = useAlbumLead();
  const photos = lead?.photos.length ? lead.photos : original;
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [active, setActive] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const originals = photos.map((p) => p.urlFull).filter(Boolean);

  const openAt = (next: number) => {
    if (!originals.length) return;
    setIndex(Math.min(Math.max(next, 0), originals.length - 1));
    setOpen(true);
  };

  const goTo = (next: number) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  };

  if (!photos.length) return <Cover cover={cover} ratio="1-1" artSize={56} rounded />;

  return (
    <>
      <div
        ref={scroller}
        className="lm-detail__carousel"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (!el.clientWidth) return;
          const next = Math.round(el.scrollLeft / el.clientWidth);
          if (next !== active) setActive(next);
        }}
      >
        {photos.map((photo, i) => (
          <button
            key={photo.filename}
            type="button"
            className="lm-detail__slide"
            aria-label={`查看第 ${i + 1} 张原图`}
            onClick={() => openAt(i)}
          >
            <Cover
              cover={{ gradient: cover.gradient, url: photo.url }}
              ratio="1-1"
              artSize={48}
              rounded
            />
          </button>
        ))}
      </div>
      {photos.length > 1 ? (
        <div className="lm-detail__dots" role="group" aria-label="图片切换">
          {photos.map((photo, i) => (
            <button
              key={photo.filename}
              type="button"
              className={i === active ? "lm-detail__dot lm-detail__dot--active" : "lm-detail__dot"}
              aria-label={`第 ${i + 1} 张`}
              aria-current={i === active}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      ) : null}

      <Lightbox
        open={open}
        onClose={() => setOpen(false)}
        images={originals}
        index={index}
        onIndexChange={setIndex}
        alt={`${title} 实物图`}
      />
    </>
  );
}
