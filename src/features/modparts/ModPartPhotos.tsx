"use client";

import { useEffect, useRef, useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle, ModelPhoto } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ModPartPhotos({ photos, cover, partId }: { photos: ModelPhoto[]; cover: CoverStyle; partId: string }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const active = useRef(0);
  const storageKey = `lemo.work.image.${partId}`;
  const last = Math.max(0, photos.length - 1);

  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    let saved = 0;
    try { saved = Number(sessionStorage.getItem(storageKey)) || 0; } catch { /* 默认首图 */ }
    const initial = Math.max(0, Math.min(last, Math.floor(saved)));
    active.current = initial;
    setIndex(initial);
    element.scrollLeft = initial * element.clientWidth;
    const observer = new ResizeObserver(() => {
      element.scrollLeft = active.current * element.clientWidth;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [last, storageKey]);

  function remember(position: number) {
    if (position === active.current) return;
    active.current = position;
    setIndex(position);
    try { sessionStorage.setItem(storageKey, String(position)); } catch { /* 图集不依赖存储 */ }
  }

  function select(position: number, animate = true) {
    const selected = Math.max(0, Math.min(last, position));
    const element = rail.current;
    if (!element) return;
    const smooth = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left: selected * element.clientWidth, behavior: smooth ? "smooth" : "instant" });
    if (!smooth) remember(selected);
  }

  if (photos.length === 0) return <Cover cover={cover} ratio="16-9" rounded />;
  const shown = Math.min(index, last);

  return (
    <div className="lm-gallery lm-work-gallery" role="region" aria-roledescription="图集" aria-label="作品效果图">
      <div className="lm-work-gallery__stage">
        <div className="lm-work-gallery__rail" ref={rail} onScroll={(event) => {
          const { clientWidth, scrollLeft } = event.currentTarget;
          if (clientWidth) remember(Math.max(0, Math.min(last, Math.round(scrollLeft / clientWidth))));
        }}>
          {photos.map((photo, position) => (
            <button key={photo.filename} type="button" className="lm-work-gallery__hero"
              tabIndex={position === shown ? 0 : -1} aria-label={`查看第 ${position + 1} 张原图，共 ${photos.length} 张`}
              onClick={() => { select(position, false); setOpen(true); }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const next = Math.max(0, Math.min(last, shown + (event.key === "ArrowRight" ? 1 : -1)));
                select(next, false);
                rail.current?.querySelectorAll("button")[next]?.focus({ preventScroll: true });
              }}>
              <Cover cover={{ ...cover, url: photo.urlLg || photo.url }} ratio="16-9" fit="contain" eager={position === 0} />
            </button>
          ))}
        </div>
        {photos.length > 1 ? <span className="lm-work-gallery__count" aria-hidden>{shown + 1} / {photos.length}</span> : null}
      </div>
      {photos.length > 1 ? (
        <div className="lm-gallery__thumbs lm-work-gallery__thumbs" role="group" aria-label="改件效果图切换">
          {photos.map((photo, position) => (
            <button key={photo.filename} type="button" aria-pressed={position === shown}
              aria-label={`查看第 ${position + 1} 张效果图`}
              className={cn("lm-gallery__thumb", position === shown && "lm-gallery__thumb--active")}
              onClick={() => select(position)}>
              <Cover cover={{ gradient: cover.gradient, url: photo.url }} height={54} rounded />
              <span className="lm-work-gallery__dot" aria-hidden />
            </button>
          ))}
        </div>
      ) : null}
      <Lightbox open={open} onClose={() => setOpen(false)} images={photos.map((photo) => photo.urlFull)}
        index={shown} onIndexChange={(position) => select(position, false)} alt="改件效果图" />
    </div>
  );
}
