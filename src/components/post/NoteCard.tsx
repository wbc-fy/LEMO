"use client";

/**
 * 小红书式笔记卡（瀑布流单元）
 * 共享组件：首页瀑布流与个人主页「笔记/喜欢」双消费方——
 * 2026-10 模块化重构自 features/feed 上提至 components/post，消除 feature 横向耦合。
 * 结构：不等高封面图 + 标题（最多 2 行）+ 作者行（小圆头像 + 昵称 + ❤ 喜欢数）
 * - 封面比例按帖子 ID 稳定哈希在 3:4 / 1:1 / 4:5 / 16:9 中挑选，
 *   同一帖子在任何页面/任何次渲染比例一致，瀑布流才有自然错落感；
 * - 已喜欢的笔记心形显示小红书红（读取本地互动记录，跨组件联动）；
 * - 广告帖保留"广告/赞助"角标（规范硬性要求）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconHeart } from "@/components/ui/Icons";
import { useInteractions } from "@/lib/interactions";
import type { Post } from "@/lib/types";
import { formatCount } from "@/lib/utils";

/** 瀑布流可选封面比例（制造错落高度） */
const RATIOS = ["3-4", "1-1", "4-5", "16-9"] as const;

/** 按 ID 稳定哈希挑比例：与渲染环境无关，SSR/CSR 一致，避免水合闪烁 */
function pickRatio(id: string): (typeof RATIOS)[number] {
  let h = 0;
  for (let i = 0; i < (id?.length ?? 0); i += 1) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return RATIOS[h % RATIOS.length];
}

interface NoteCardProps {
  post: Post;
  /** 强制显示"已喜欢"（他人主页的喜欢列表用：那是主页主人赞过的） */
  forceLiked?: boolean;
}

export default function NoteCard({ post, forceLiked = false }: NoteCardProps) {
  const { isLiked } = useInteractions();
  if (!post) return null; // 数据异常防御：单卡坏数据不拖垮整个流

  const cover = post.covers?.[0] ?? post.authorAvatar;
  const liked = forceLiked || isLiked(post.id);
  const likeCount = Math.max(0, (post.likes ?? 0) + (liked && !forceLiked ? 1 : 0));
  const ratio = pickRatio(post.id);
  /* 批次14（帖子多图）：多图角标张数。读的是派生图集 photos（服务端 photo 文件字段
     三档派生），老帖/mock 帖没有该字段 → 0 → 不显角标（不虚报） */
  const photoCount = post.photos?.length ?? 0;

  return (
    <Link
      href={`/posts/${post.id}`}
      className="lm-note"
      aria-label={`查看笔记：${post.title}${photoCount > 1 ? `（${photoCount} 张图）` : ""}`}
    >
      <div style={{ position: "relative" }}>
        {post.isAd ? (
          <span className="lm-corner-badge">
            <AdBadge label={post.adLabel ?? "广告"} />
          </span>
        ) : null}
        {/* 多图角标占右上角（广告标在左上，两不冲突）；纯装饰，张数已进 aria-label */}
        {photoCount > 1 ? (
          <span className="lm-corner-badge lm-corner-badge--right" aria-hidden>
            <span className="lm-badge lm-badge--neutral">{photoCount} 图</span>
          </span>
        ) : null}
        <Cover cover={cover} ratio={ratio} artSize={44} />
      </div>
      <div className="lm-note__body">
        <div className="lm-note__title lm-ellipsis-2">{post.title}</div>
        <div className="lm-note__author">
          <span className="lm-note__avatar" aria-hidden>
            <Cover cover={post.authorAvatar} height={18} artSize={10} />
          </span>
          <span className="lm-note__name lm-ellipsis-1">{post.authorName}</span>
          <span
            className="lm-note__like"
            style={{ color: liked ? "var(--lemo-primary)" : undefined }}
          >
            <IconHeart size={13} filled={liked} /> {formatCount(likeCount)}
          </span>
        </div>
      </div>
    </Link>
  );
}
