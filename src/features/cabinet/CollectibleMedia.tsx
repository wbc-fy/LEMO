"use client";

/**
 * 藏品媒体的原图出口（指南 11）
 * - 主图 + 实物图集都走 Lightbox；列表只加载缩略图（url），
 *   原图（urlFull）只在点开灯箱时才请求——「图片按需加载原图」的落点
 * - 无图时主图仍由 Cover 的渐变占位承担（中性占位，不破图）
 */
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle, ModelPhoto } from "@/lib/types";

export default function CollectibleMedia({
  cover,
  photos,
  title,
}: {
  cover: CoverStyle;
  photos: ModelPhoto[];
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const originals = photos.map((p) => p.urlFull).filter(Boolean);
  const canZoom = originals.length > 0;

  const openAt = (next: number) => {
    if (!canZoom) return;
    setIndex(Math.min(Math.max(next, 0), originals.length - 1));
    setOpen(true);
  };

  /* 封面在 photos 里的位置（cover.photo 持久化选中键）；找不到就按第一张 */
  const coverIndex = Math.max(
    0,
    photos.findIndex((p) => p.filename === cover.photo)
  );

  return (
    <>
      {canZoom ? (
        <button
          type="button"
          className="lm-detail__hero-button"
          aria-label={`查看原图：${title}`}
          onClick={() => openAt(coverIndex)}
        >
          <Cover cover={cover} ratio="1-1" artSize={56} rounded />
        </button>
      ) : (
        <Cover cover={cover} ratio="1-1" artSize={56} rounded />
      )}

      {photos.length ? (
        <section className="lm-detail__section">
          <h2 className="lm-detail__section-title">实物图集</h2>
          <div className="lm-detail__gallery">
            {photos.map((photo, i) => (
              <button
                key={photo.filename}
                type="button"
                className="lm-detail__gallery-item"
                aria-label={`查看第 ${i + 1} 张原图`}
                onClick={() => openAt(i)}
              >
                <Cover
                  cover={{ gradient: ["#e6eaf0", "#f2f5f8"], url: photo.url }}
                  ratio="1-1"
                  artSize={32}
                  rounded
                />
              </button>
            ))}
          </div>
        </section>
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
