"use client";

/**
 * 帖子详情图片区（批次13③ 建立；批次14 贴吧式整改；批次14 多图升级）。
 * 按数据形态三条路径分流，目的是**旧帖零回归**：
 *  ① 多图（photos.length>1，迁移 1793400000 之后发的帖）：主图=选中封面（起点索引按
 *     covers[0].photo 命中，与展柜详情抽屉同款排布），下方缩略条点切，点大图进灯箱
 *     还能左右滑遍历九张；**主图容器固定 4:5 比例 + contain**——图片尺寸参差时
 *     换图不再改高度（移动端「页面来回伸缩」实锤），完整显示不裁切的旧约束不变；
 *  ② 单图（photos.length===1）：沿用限高自适应完整显示（Cover maxHeight 变体——固定
 *     16-9 裁掉竖图上下是「帖子进去看不全」的实锤根因），点图看原图；
 *  ③ 无真实照片（预设渐变封面：老帖、mock 帖、草稿）：保持原 covers 网格，不给灯箱
 *     点击（没有原图可看，诚实降级）。
 * 三档口径（批次13③ 纪律，全站唯一原图出口=Lightbox）：主图吃 1080x0、列表卡片吃
 * 640x0、灯箱吃原图 urlFull。photos/photoFull/photoLg 均由 posts.ts 读取端派生，
 * 其中 photoLg/photoFull 在多图语义下指**选中那一张**（withPhotoSelection 折算）。
 * 图片本身就是原图入口，键盘和触摸都打开当前选中的照片。
 */
import { cardPhoto } from "@/lib/cardPhoto";
import { useRef, useState, type KeyboardEvent } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle, ModelPhoto } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PostGalleryProps {
  covers: CoverStyle[];
  preview?: boolean;
  /** 批次14：整帖图集（三档派生，withPostPhoto 注入；老帖/mock/离线副本缺省） */
  photos?: ModelPhoto[];
  /** photo 文件字段的**选中封面那张**原图直链（无照片时缺省=不进灯箱） */
  photoFull?: string;
  /** 批次14：选中封面那张的 1080x0 详情档 */
  photoLg?: string;
}

export default function PostGallery({ covers, photos, photoFull, photoLg, preview }: PostGalleryProps) {
  // 旧帖可能把实图和装饰预设放在同一组 covers，只有实图参与翻页。
  const list = photos?.length || photoFull ? photos ?? [] : covers.flatMap((cover, i) =>
    cover.url ? [{ filename: cover.photo || String(i), url: cover.url, urlLg: cover.url, urlFull: cover.url }] : []
  );
  const touch = useRef<{ x: number; y: number } | null>(null);
  /* 起点=库里选中的那一张（covers[0].photo 是入库的用户意图）；命中失败落首张 */
  const [idx, setIdx] = useState(() => {
    const at = list.findIndex((p) => p.filename === covers[0]?.photo);
    return at >= 0 ? at : 0;
  });
  const [open, setOpen] = useState(false);

  // 首张大图已在加载，缩略条复用同一地址。切图后也不补下载首张的小图。
  const [firstImage] = useState(() => list[idx]?.urlLg);

  if (!covers.length) return null;
  if (covers[0].noteArt && !photos?.length && !photoFull) {
    return (
      <figure className="lm-gallery lm-gallery--post lm-note-art">
        <Cover cover={covers[0]} maxHeight="min(55vh, 480px)" eager />
        <figcaption className="lm-meta">AI 生成封面</figcaption>
      </figure>
    );
  }
  const multi = list.length > 1;
  const safeIdx = list.length ? Math.min(Math.max(idx, 0), list.length - 1) : 0;
  const main = list[safeIdx];

  /* ---------- ③ 无真实照片：预设渐变封面（可多张）走原网格，零灯箱 ---------- */
  if (!list.length && !photoFull) {
    return (
      <div className="lm-gallery lm-gallery--post">
        <div className={cn("lm-gallery__presets", covers.length > 1 && "lm-gallery__presets--grid")}>
          {covers.map((c, i) => (
            <div key={i} className="lm-gallery__preset">
              <Cover cover={c} ratio="1-1" artSize={44} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const zoom = preview ? {} : {
    role: "button",
    tabIndex: 0,
    "aria-label": multi ? `查看第 ${safeIdx + 1} 张原图` : "查看原图",
    onClick: () => setOpen(true),
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setOpen(true);
    },
  };

  /* 单图和多图共用整图入口，预览不打开灯箱。 */
  if (!multi) {
    const original = preview ? undefined : photoFull ?? main?.urlFull;
    return (
      <>
        <div className="lm-gallery lm-gallery--post">
          <div className="lm-photo-frame" {...zoom}>
            <Cover
              cover={{ ...covers[0], url: photoLg ?? main?.urlLg ?? covers[0]?.url }}
              maxHeight="min(75vh, 640px)"
              artSize={44}
              eager
            />
          </div>
        </div>
        <Lightbox
          open={open}
          images={original ? [original] : []}
          index={0}
          onClose={() => setOpen(false)}
          alt="帖子原图"
        />
      </>
    );
  }

  /* ---------- ① 多图：主图（选中那张）+ 缩略条点切 + 灯箱遍历 ----------
     图片按自身比例展示但限高（竖长图不撑满整屏）：contain 保完整显示，
     圆点落在图下方白底上（与小红书详情页同构）。桌面仍显示缩略条。 */
  return (
    <>
      <div className="lm-gallery lm-gallery--post">
        <div
          className="lm-photo-frame lm-gallery__swipe"
          {...zoom}
          onTouchStart={({ touches }) => {
            touch.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null;
          }}
          onTouchCancel={() => { touch.current = null; }}
          onTouchEnd={({ changedTouches }) => {
            const start = touch.current;
            touch.current = null;
            if (!start) return;
            const dx = changedTouches[0].clientX - start.x;
            const dy = changedTouches[0].clientY - start.y;
            if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            setIdx((safeIdx + (dx < 0 ? 1 : -1) + list.length) % list.length);
          }}
        >
          <Cover
            cover={{ ...covers[0], url: main.urlLg }}
            maxHeight="min(80vh, 720px)"
            artSize={44}
            eager
          />
        </div>
        {/* 圆点在图片下方白底上（不是压在图上） */}
        <div className="lm-gallery__dots" role="tablist" aria-label="图片切换">
          {list.map((p, i) => (
            <button
              key={`dot-${p.filename || i}`}
              type="button"
              role="tab"
              aria-selected={i === safeIdx}
              aria-label={`第 ${i + 1} 张图${i === safeIdx ? "（当前）" : ""}`}
              className={cn("lm-gallery__dot", i === safeIdx && "lm-gallery__dot--active")}
              onClick={() => {
                setIdx(i);
              }}
            />
          ))}
        </div>
        <div className="lm-gallery__thumbs" role="tablist" aria-label="帖子图片切换">
          {list.map((p, i) => (
            <button
              key={p.filename || i}
              type="button"
              role="tab"
              aria-selected={i === safeIdx}
              aria-label={`查看第 ${i + 1} 张图${i === safeIdx ? "（当前）" : ""}`}
              onClick={() => {
                setIdx(i);
              }}
              className={cn("lm-gallery__thumb", i === safeIdx && "lm-gallery__thumb--active")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- 首张复用主图，其余按需加载缩略档 */}
              <img src={p.urlLg === firstImage ? p.urlLg : cardPhoto(p.url, "posts")} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      </div>
      <Lightbox
        open={open}
        images={list.map((p) => p.urlFull)}
        index={safeIdx}
        onIndexChange={setIdx}
        onClose={() => setOpen(false)}
        alt="帖子原图"
      />
    </>
  );
}
