"use client";

/**
 * 改件条目页效果图画廊（M0-b）——PostGallery 同款三档口径的精简版：
 * 主图=1080 展示档（urlLg 回落 urlFull/url），缩略条=640 档，灯箱只吃 urlFull
 * （「灯箱是全站唯一原图出口」纪律，红线 10）。无效果图时回落渐变封面占位
 * （lm-cover 契约：弱网不破图）。样式类复用 lm-gallery 族（不新增范式）。
 */
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle, ModelPhoto } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ModPartPhotos({ photos, cover }: { photos: ModelPhoto[]; cover: CoverStyle }) {
  const [idx, setIdx] = useState(0);
  const [open, setOpen] = useState(false);

  if (photos.length === 0) {
    return <Cover cover={cover} ratio="16-9" rounded />;
  }
  const safeIdx = Math.min(Math.max(idx, 0), photos.length - 1);
  const main = photos[safeIdx];
  const mainCover: CoverStyle = { ...cover, url: main.urlLg || main.urlFull || main.url };
  return (
    <div className="lm-gallery lm-work-gallery">
      {/* 11-16 王睿令：展示全貌（contain 不裁，帖子 PostGallery 同语义）+ 当帧 eager；
          16:9 横排比例与右栏模型预览等高（.lm-moddetail__media 双栏同宽同比例） */}
      <button type="button" className="lm-work-gallery__hero" aria-label="查看原图" onClick={() => setOpen(true)}>
        <Cover cover={mainCover} ratio="16-9" fit="contain" eager />
        {photos.length > 1 ? <span className="lm-work-gallery__count">{safeIdx + 1} / {photos.length}</span> : null}
      </button>
      {photos.length > 1 ? (
        <div className="lm-gallery__thumbs lm-work-gallery__thumbs" role="group" aria-label="改件效果图切换">
          {photos.map((p, i) => (
            <button
              key={p.filename}
              type="button"
              aria-pressed={i === safeIdx}
              aria-label={`查看第 ${i + 1} 张效果图`}
              className={cn("lm-gallery__thumb", i === safeIdx && "lm-gallery__thumb--active")}
              onClick={() => setIdx(i)}
            >
              <Cover cover={{ gradient: cover.gradient, url: p.url }} height={54} rounded />
              <span className="lm-work-gallery__dot" aria-hidden />
            </button>
          ))}
        </div>
      ) : null}
      <Lightbox
        open={open}
        onClose={() => setOpen(false)}
        images={photos.map((p) => p.urlFull)}
        index={safeIdx}
        onIndexChange={setIdx}
        alt="改件效果图"
      />
    </div>
  );
}
