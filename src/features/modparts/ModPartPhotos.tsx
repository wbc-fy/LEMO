"use client";

/**
 * 改件效果图（概念图 05：**一张大图 + 底部圆点**，点击进灯箱看原图）。
 *
 * - 横滑整图吸附：每张 slide 占满容器宽，滑动停在整张；圆点指示当前位置。
 * - 不做缩略条（概念图里没有；详情页只保留"看大图"这一件事）。
 * - 比例 4:3、cover 铺满：概念图的大图是满幅裁切，比 16:9 contain 更有冲击力。
 * - 灯箱只吃 urlFull（「灯箱是全站唯一原图出口」纪律）。
 * - 当前序号进 sessionStorage（按作品 id），从详情返回列表再进来仍是那张。
 */
import { useEffect, useRef, useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle, ModelPhoto } from "@/lib/types";

export default function ModPartPhotos({
  photos,
  cover,
  partId,
}: {
  photos: ModelPhoto[];
  cover: CoverStyle;
  partId: string;
}) {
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

  function select(position: number) {
    const selected = Math.max(0, Math.min(last, position));
    const element = rail.current;
    if (!element) return;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left: selected * element.clientWidth, behavior: smooth ? "smooth" : "instant" });
    if (!smooth) remember(selected);
  }

  if (photos.length === 0) return <Cover cover={cover} ratio="4-3" rounded />;
  const shown = Math.min(index, last);

  return (
    <div className="lm-work-gallery" role="region" aria-roledescription="图集" aria-label="作品效果图">
      <div className="lm-work-gallery__rail" ref={rail} onScroll={(event) => {
        const { clientWidth, scrollLeft } = event.currentTarget;
        if (clientWidth) remember(Math.max(0, Math.min(last, Math.round(scrollLeft / clientWidth))));
      }}>
        {photos.map((photo, position) => (
          <button
            key={photo.filename}
            type="button"
            className="lm-work-gallery__hero"
            tabIndex={position === shown ? 0 : -1}
            aria-label={`查看第 ${position + 1} 张原图，共 ${photos.length} 张`}
            onClick={() => { select(position); setOpen(true); }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const next = Math.max(0, Math.min(last, shown + (event.key === "ArrowRight" ? 1 : -1)));
              select(next);
              rail.current?.querySelectorAll("button")[next]?.focus({ preventScroll: true });
            }}
          >
            <Cover cover={{ ...cover, url: photo.urlLg || photo.url }} ratio="4-3" eager={position === 0} />
          </button>
        ))}
      </div>

      {photos.length > 1 ? (
        <div className="lm-work-gallery__dots" role="group" aria-label="效果图切换">
          {photos.map((photo, position) => (
            <button
              key={photo.filename}
              type="button"
              className="lm-work-gallery__dot"
              aria-label={`查看第 ${position + 1} 张`}
              aria-pressed={position === shown}
              onClick={() => select(position)}
            />
          ))}
        </div>
      ) : null}

      <Lightbox
        open={open}
        onClose={() => setOpen(false)}
        images={photos.map((photo) => photo.urlFull)}
        index={shown}
        onIndexChange={setIndex}
        alt="改件效果图"
      />
    </div>
  );
}
