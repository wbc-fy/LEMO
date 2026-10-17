/**
 * 广场作品卡片（规范 §04.1：封面 4:5、圆角 16；标题最多 2 行、作者 1 行）
 * 重点是照片而非边框；广告帖必须带"广告/赞助"角标（§08.2）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconHeart } from "@/components/ui/Icons";
import type { Post } from "@/lib/types";
import { formatCount } from "@/lib/utils";

export default function PlazaCard({ post }: { post: Post }) {
  if (!post) return null; // 数据异常防御：单卡坏数据不拖垮整个流
  const cover = post.covers?.[0] ?? post.authorAvatar;
  return (
    <Link href={`/posts/${post.id}`} className="lm-card" aria-label={`查看帖子：${post.title}`}>
      <div style={{ position: "relative" }}>
        {post.isAd ? (
          <span className="lm-corner-badge">
            <AdBadge label={post.adLabel ?? "广告"} />
          </span>
        ) : null}
        <Cover cover={cover} ratio="4-5" emojiSize={44} />
      </div>
      <div className="lm-card__body">
        <div className="lm-card__title lm-ellipsis-2" style={{ fontSize: 15 }}>
          {post.title}
        </div>
        <div className="lm-row--between" style={{ marginTop: 6 }}>
          <span className="lm-meta lm-ellipsis-1" style={{ maxWidth: "60%" }}>
            {post.authorName}
          </span>
          <span className="lm-meta" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <IconHeart size={13} /> {formatCount(post.likes)}
          </span>
        </div>
      </div>
    </Link>
  );
}
