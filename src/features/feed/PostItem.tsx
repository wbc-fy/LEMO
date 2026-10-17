/**
 * 论坛帖子行（贴吧式单列列表，规范 §05.1）
 * 论坛流内不出现商业广告（广告帖不会传入本组件，由 api 层过滤）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconComment, IconHeart } from "@/components/ui/Icons";
import type { Post } from "@/lib/types";
import { formatCount, timeAgo } from "@/lib/utils";

export default function PostItem({ post }: { post: Post }) {
  if (!post) return null;
  return (
    <Link href={`/posts/${post.id}`} className="lm-card lm-card--pad" aria-label={`查看帖子：${post.title}`}>
      <div className="lm-row" style={{ alignItems: "flex-start", gap: 12 }}>
        {/* 作者头像（渐变占位） */}
        <div style={{ flex: "none", width: 40, height: 40, borderRadius: "50%", overflow: "hidden" }}>
          <Cover cover={post.authorAvatar} height={40} emojiSize={18} />
        </div>
        <div className="lm-col" style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <div className="lm-row" style={{ gap: 6 }}>
            <span className="lm-badge lm-badge--neutral">{post.board}</span>
            {/* 广告帖在任何位置出现都必须带标识（规范 §08.2） */}
            {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
            {post.kind === "text" ? null : <span className="lm-meta">图文</span>}
          </div>
          <div style={{ fontWeight: 600, lineHeight: 1.4 }} className="lm-ellipsis-2">
            {post.title}
          </div>
          {post.excerpt ? (
            <div className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>
              {post.excerpt}
            </div>
          ) : null}
          <div className="lm-row lm-meta" style={{ gap: 12, marginTop: 2 }}>
            <span className="lm-ellipsis-1" style={{ maxWidth: 110 }}>{post.authorName}</span>
            <span>{timeAgo(post.lastReplyTime)}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              <IconComment size={13} /> {formatCount(post.comments?.length ?? 0)}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              <IconHeart size={13} /> {formatCount(post.likes)}
            </span>
          </div>
        </div>
        {/* 首图缩略（图文帖） */}
        {post.covers?.[0] ? (
          <div style={{ flex: "none", width: 64, borderRadius: 8, overflow: "hidden" }}>
            <Cover cover={post.covers[0]} ratio="1-1" emojiSize={24} />
          </div>
        ) : null}
      </div>
    </Link>
  );
}
