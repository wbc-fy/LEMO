"use client";

/**
 * 帖子详情图片区（批次13③ 建立；批次14 贴吧式整改，原 posts/[id] RSC 内联网格的客户端化）：
 * - 单图**限高自适应完整显示**（Cover maxHeight 变体：解除 16-9 固定比例——旧版
 *   cover 裁切竖图上下切掉是「帖子进去看不全」实锤根因），消费 1080x0 详情档
 *   （photoLg，withPostPhoto 派生；缺省回落 covers[0].url 640x0）；
 * - 「查看原图」：有真实照片（photoFull 非空）时点击开全屏 Lightbox（原图直链，
 *   全站唯一原图出口；批次14 引擎 YARL 支持双击/捏合缩放与滑动）+ 图下提示行；
 *   预设渐变封面无原图可看，不加点击（诚实降级）；
 * - 多图 covers 只有首张对应 photo 文件字段（帖子域单图语义，其余是预设渐变），
 *   网格保持 1-1 裁切缩略（贴吧九宫格同款），灯箱只喂一张。
 */
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle } from "@/lib/types";

interface PostGalleryProps {
  covers: CoverStyle[];
  /** photo 文件字段的原图直链（posts.ts withPostPhoto 派生；mock/本地帖缺省） */
  photoFull?: string;
  /** 批次14：1080x0 详情档（withPostPhoto 派生）；单图大图优先消费，缺省回落 640x0 */
  photoLg?: string;
}

export default function PostGallery({ covers, photoFull, photoLg }: PostGalleryProps) {
  const [open, setOpen] = useState(false);
  if (!covers.length) return null;
  const single = covers.length === 1;
  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: single ? "1fr" : "repeat(2, 1fr)",
          gap: 8,
        }}
      >
        {covers.map((c, i) => (
          <div key={i} style={{ borderRadius: 12, overflow: "hidden" }}>
            <Cover
              /* 单图：限高自适应完整显示 + 1080x0 详情档；多图：1-1 裁切缩略 */
              cover={single && photoLg ? { ...c, url: photoLg } : c}
              ratio="1-1"
              maxHeight={single ? "min(75vh, 640px)" : undefined}
              emojiSize={44}
              onClick={i === 0 && photoFull ? () => setOpen(true) : undefined}
            />
          </div>
        ))}
      </div>
      {photoFull ? (
        <p className="lm-meta" style={{ margin: "-4px 0 0", textAlign: "center", fontSize: 12 }}>
          点击{single ? "图片" : "首图"}可查看原图（双击缩放）
        </p>
      ) : null}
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
