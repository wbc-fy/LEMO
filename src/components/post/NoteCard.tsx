"use client";

/**
 * 小红书式笔记卡（瀑布流单元）
 * 共享组件：首页瀑布流与个人主页「笔记/喜欢」双消费方——
 * 2026-10 模块化重构自 features/feed 上提至 components/post，消除 feature 横向耦合。
 * 结构：统一 4:5 封面 + 标题（固定两行盒）+ 作者行（小圆头像 + 昵称 + ❤ 喜欢数）
 * - 11-16 王睿令「移动端帖子大小不一不整齐」：废掉旧 ID 哈希四比例错落设计，
 *   封面恒 4:5（桌面 ≥960 由 feed-desktop.css 覆盖 16:9），卡高全等成整齐行；
 * - 已喜欢的笔记心形显示小红书红（读取本地互动记录，跨组件联动）；
 * - 广告帖保留"广告/赞助"角标（规范硬性要求）。
 */
import { memo } from "react";
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconHeart } from "@/components/ui/Icons";
import { usePostLike } from "@/lib/interactions";
import type { Post } from "@/lib/types";
import { formatCount } from "@/lib/utils";

interface NoteCardProps {
  post: Post;
  /** 强制显示"已喜欢"（他人主页的喜欢列表用：那是主页主人赞过的） */
  forceLiked?: boolean;
  /** 首屏前两张：不要 lazy，直接参与 LCP（其余卡片仍懒加载省流） */
  eager?: boolean;
}

function NoteCard({ post, forceLiked = false, eager = false }: NoteCardProps) {
  const { liked: mine, count: likeCount } = usePostLike(post?.id ?? "", post?.likes ?? 0);
  if (!post) return null; // 数据异常防御：单卡坏数据不拖垮整个流

  const images = post.covers?.filter((item) => item.url) ?? [];
  const cover = images[0];
  const liked = forceLiked || mine;
  /* 服务端 likes 已含本机赞，禁止按 liked 无条件 +1（双重计数根因①）；
     乐观增量只存在于「刚切换、写穿未回拉」窗口，由互动状态中心管理 */
  /* 批次14（帖子多图）：多图角标张数。读的是派生图集 photos（服务端 photo 文件字段
     三档派生），老帖只计带图片地址的封面 */
  const photoCount = post.photos?.length || images.length;

  return (
    <Link
      href={`/posts/${post.id}`}
      className="lm-note"
      /* 2026-12-07 首屏性能批：关掉自动 prefetch。详情路由是动态页（有 loading.tsx），
         每张可见卡都会预取一次 RSC + 该路由的 chunks；实测首屏 6 张卡因此多 6 条
         `_rsc` 请求与约 60KB JS，和封面图抢同一批连接。点击时再取只多一次正常导航。 */
      prefetch={false}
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
        {cover ? <Cover cover={cover} ratio="4-5" artSize={44} eager={eager} /> :
          <div className="lm-note-paper" aria-hidden>
            <small>{post.board || "玩家笔记"}</small>
            <strong>{post.title}</strong>
          </div>}
      </div>
      <div className="lm-note__body">
        {(cover || post.excerpt) && (
          <div className="lm-note__title lm-ellipsis-2">{cover ? post.title : post.excerpt}</div>
        )}
        {!!post.tags?.length && (
          <div className="lm-note__topics lm-ellipsis-1">
            {post.tags.slice(0, 2).map(tag => <span key={tag}>#{tag}</span>)}
          </div>
        )}
        <div className="lm-note__author">
          <span className="lm-note__avatar" aria-hidden>
            <Cover cover={post.authorAvatar} height={18} artSize={10} />
          </span>
          <span className="lm-note__name lm-ellipsis-1">{post.platformSample && <span className="lm-meta">平台示例 · </span>}{post.authorName}</span>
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

export default memo(NoteCard);
