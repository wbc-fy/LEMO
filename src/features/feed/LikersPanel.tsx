"use client";

/**
 * 赞 tab 面板（2026-11-24 B站详情页双 tab 批）：getPostLikers 拉 like 行 +
 * 作者富化；行 = 头像 + 名字 + 时间（B站赞和转发列表语言，无转发语义不造）。
 * 空态诚实（还没有人喜欢）；加载态 meta 行；失败回空列表同空态（不假装有）。
 */
import { useEffect, useState } from "react";
import AvatarLink from "@/components/ui/AvatarLink";
import { EmptyState } from "@/components/ui/States";
import { IconHeart } from "@/components/ui/Icons";
import { getPostLikers, type PostLiker } from "@/lib/api";
import { timeAgo } from "@/lib/utils";

export default function LikersPanel({ postId, likeCount }: { postId: string; likeCount: number }) {
  const [rows, setRows] = useState<PostLiker[] | null>(null);

  useEffect(() => {
    let alive = true;
    getPostLikers(postId).then((r) => {
      if (alive) setRows(r);
    });
    return () => {
      alive = false;
    };
  }, [postId, likeCount]);

  if (rows === null) return <p className="lm-meta lm-likers__loading">加载中…</p>;
  if (!rows.length) {
    return <EmptyState icon={<IconHeart size={40} strokeWidth={1.5} />} text="还没有人喜欢这条帖子" />;
  }
  return (
    <div className="lm-likers">
      {rows.map((r) => (
        <div key={r.id} className="lm-likers__row">
          <AvatarLink handle={r.handle} name={r.name} cover={r.avatar} size={32} artSize={15} />
          <span className="lm-likers__name lm-ellipsis-1">{r.name}</span>
          <span className="lm-meta" suppressHydrationWarning>{timeAgo(r.time)}</span>
        </div>
      ))}
    </div>
  );
}