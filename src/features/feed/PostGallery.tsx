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
 * 批次14 切换提速两条：① 主图 `eager`（当帧内容不该 lazy）+ 展示档预取（相邻两张先行，
 * 用户翻过一张再补齐其余）；② 主图右上角固定「原图」角标——三档纪律里"默认压缩、
 * 原图按需"此前只靠点整张图发现，看不见就等于没有。
 */
import { useEffect, useRef, useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import PhotoOriginalAction from "@/components/ui/PhotoOriginalAction";
import type { CoverStyle, ModelPhoto } from "@/lib/types";
import { preloadPhotoTiers } from "@/lib/image";
import { cn } from "@/lib/utils";

interface PostGalleryProps {
  covers: CoverStyle[];
  /** 批次14：整帖图集（三档派生，withPostPhoto 注入；老帖/mock/离线副本缺省） */
  photos?: ModelPhoto[];
  /** photo 文件字段的**选中封面那张**原图直链（无照片时缺省=不进灯箱） */
  photoFull?: string;
  /** 批次14：选中封面那张的 1080x0 详情档 */
  photoLg?: string;
}

export default function PostGallery({ covers, photos, photoFull, photoLg }: PostGalleryProps) {
  const list = photos ?? [];
  /* 起点=库里选中的那一张（covers[0].photo 是入库的用户意图）；命中失败落首张 */
  const [idx, setIdx] = useState(() => {
    const at = list.findIndex((p) => p.filename === covers[0]?.photo);
    return at >= 0 ? at : 0;
  });
  const [open, setOpen] = useState(false);
  /* 用户是否手动翻过图——翻过才把其余展示档补齐（没翻的人不该被多下几张图） */
  const engagedRef = useRef(false);

  /* 展示档预取（批次14 切换提速）：默认只补相邻两张——"看下一张"几乎总是下一步；
     真翻过一张之后再把其余补齐。原图永远不预取（灯箱才是原图出口，按需加载）。
     deps 用 photos 而不是每次 render 新造的 list，避免同一批 URL 反复重跑。 */
  useEffect(() => {
    const items = photos ?? [];
    if (items.length < 2) return;
    const at = items.length ? Math.min(Math.max(idx, 0), items.length - 1) : 0;
    preloadPhotoTiers([
      items[(at + 1) % items.length]?.urlLg,
      items[(at - 1 + items.length) % items.length]?.urlLg,
    ]);
    if (engagedRef.current) preloadPhotoTiers(items.map((p) => p.urlLg));
  }, [photos, idx]);

  if (!covers.length) return null;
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

  /* ---------- ② 单图：限高自适应完整显示 + 点图/角标看原图 ---------- */
  if (!multi) {
    return (
      <>
        <div className="lm-gallery lm-gallery--post">
          <div className="lm-photo-frame">
            <Cover
              cover={{ ...covers[0], url: photoLg ?? covers[0]?.url }}
              maxHeight="min(75vh, 640px)"
              artSize={44}
              eager
              onClick={photoFull ? () => setOpen(true) : undefined}
            />
            {/* 有真实照片才有原图可看；预设渐变封面不给这个入口（诚实降级） */}
            {photoFull ? <PhotoOriginalAction onOpen={() => setOpen(true)} /> : null}
          </div>
        </div>
        {photoFull ? <p className="lm-gallery__hint">点击图片可查看原图（双击缩放）</p> : null}
        <Lightbox
          open={open}
          images={photoFull ? [photoFull] : []}
          index={0}
          onClose={() => setOpen(false)}
          alt="帖子原图"
        />
      </>
    );
  }

  /* ---------- ① 多图：主图（选中那张）+ 缩略条点切 + 灯箱遍历 ----------
     固定 4:5 舞台（与作品卡同一比例语言）：容器高度只由宽度决定，换图恒定；
     contain 保住「完整显示不裁切」，不同比例的图在框内留边而不是把页面撑开。 */
  return (
    <>
      <div className="lm-gallery lm-gallery--post">
        <div className="lm-photo-frame">
          {/* 小红书式：图片按自身比例铺满宽度（限高 80vh 防竖长图撑爆），
              不再套固定 4:5 留边——换图时高度随图变，圆点跟到图底 */}
          <Cover
            cover={{ ...covers[0], url: main.urlLg }}
            maxHeight="min(80vh, 720px)"
            artSize={44}
            eager
            onClick={() => setOpen(true)}
          />
          {/* 角标跟随当前这张：无障碍名带序号，开的是灯箱里的同一张原图 */}
          <PhotoOriginalAction
            onOpen={() => setOpen(true)}
            label={`查看第 ${safeIdx + 1} 张原图`}
          />
          {/* 小红书式轮播圆点：移动端缩略条收起后，这里是唯一的切图入口 */}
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
                  engagedRef.current = true;
                  setIdx(i);
                }}
              />
            ))}
          </div>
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
                engagedRef.current = true; // 翻过一张 = 真在用相册，补齐其余展示档
                setIdx(i);
              }}
              className={cn("lm-gallery__thumb", i === safeIdx && "lm-gallery__thumb--active")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- 640x0 thumb 直吃（三档派生已是省流档） */}
              <img src={p.url} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      </div>
      <p className="lm-gallery__hint">
        点击大图查看原图（双击缩放，第 {safeIdx + 1} / {list.length} 张，缩略图可切换）
      </p>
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
