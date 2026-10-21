"use client";

/**
 * 帖子详情图片区（批次13③，原 posts/[id] RSC 内联网格的客户端化）：
 * - 缩略档消费：covers[0].url = 640x0 thumb（withPostPhoto 派生），Cover 懒加载；
 * - 「查看原图」：有真实照片（photoFull 非空）时点击首图开全屏 Lightbox
 *   （原图直链，全站唯一原图出口）+ 图下「点击查看原图」提示行（可发现性——
 *   用户拍板 Q1 的字面需求）；预设渐变封面无原图可看，不加点击（诚实降级）；
 * - 多图 covers 只有首张对应 photo 文件字段（帖子域单图语义，其余是预设渐变），
 *   故灯箱只喂一张、无切换钮。
 */
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import type { CoverStyle } from "@/lib/types";

interface PostGalleryProps {
  covers: CoverStyle[];
  /** photo 文件字段的原图直链（posts.ts withPostPhoto 派生；mock/本地帖缺省） */
  photoFull?: string;
}

export default function PostGallery({ covers, photoFull }: PostGalleryProps) {
  const [open, setOpen] = useState(false);
  if (!covers.length) return null;
  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: covers.length === 1 ? "1fr" : "repeat(2, 1fr)",
          gap: 8,
        }}
      >
        {covers.map((c, i) => (
          <div key={i} style={{ borderRadius: 12, overflow: "hidden" }}>
            <Cover
              cover={c}
              ratio={covers.length === 1 ? "16-9" : "1-1"}
              emojiSize={44}
              onClick={i === 0 && photoFull ? () => setOpen(true) : undefined}
            />
          </div>
        ))}
      </div>
      {photoFull ? (
        <p className="lm-meta" style={{ margin: "-4px 0 0", textAlign: "center", fontSize: 12 }}>
          点击首图可查看原图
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
