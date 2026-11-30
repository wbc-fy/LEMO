/**
 * 统一帖子详情页（路由草案 §10.3：/posts/[id]）
 * 广场与论坛共用同一帖子（同一 ID / 点赞 / 评论，规范 §08.1）。
 * 广告帖在详情页同样展示"广告/赞助"标识。
 *
 * 2026-11-30 小红书语言改版（用户令「把帖子内部的 UI 照着小红书做」）：
 * 白底单列 —— 图片轮播 → 标题 → 正文 → #话题（点进搜索）→「猜你想搜」胶囊
 * → 时间/浏览行 → 评论区；顶部作者栏与吸底「说点什么」栏见 PostHead /
 * QuickReplyBar。旧贴吧楼号、B站双 tab 与主楼头像左排版退役。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconChevronRight, IconSearch } from "@/components/ui/Icons";
import PostGallery from "@/features/feed/PostGallery";
import PostHead from "@/features/feed/PostHead";
import PostViewTracker from "@/features/feed/PostViewTracker";
import ThreadSection from "@/features/feed/ThreadSection";
import { getBuildModelDetail, getPostById } from "@/lib/api";
import { timeAgo } from "@/lib/utils";

interface Props {
  params: Promise<{ id: string }>;
}

/* 页面标题取自帖子标题（服务端渲染） */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const post = await getPostById(id);
  return { title: post?.title ?? "帖子详情" };
}

/** 站内搜索落点（首页读取 ?q= 后自动展开搜索框并过滤） */
const searchHref = (q: string) => `/?q=${encodeURIComponent(q)}`;

export default async function PostPage({ params }: Props) {
  const { id } = await params;
  const post = await getPostById(id);
  if (!post) notFound();

  /* 关联的可预拼装型号（浏览→发现模型→预拼装 行动闭环） */
  const linkedModel = post.linkedModelId
    ? await getBuildModelDetail(post.linkedModelId)
    : undefined;

  /* 「猜你想搜」：取第一个话题；没有话题时退回论坛板块名（广场没有检索意义） */
  const guess = post.tags?.[0] || (post.board && post.board !== "广场" ? post.board : "");

  return (
    <>
      <PostHead post={post} />
      <div className="lm-page lm-page--thread">
        <ThreadSection
          postId={post.id}
          postAuthorId={post.authorId}
          initialComments={post.comments ?? []}
          initialLikes={post.likes ?? 0}
        >
          <article className="lm-note-view">
            {/* 图片区（单图限高 / 多图底部圆点 + 灯箱；桌面恢复缩略条） */}
            <PostGallery
              key={post.id}
              covers={post.covers ?? []}
              photos={post.photos}
              photoFull={post.photoFull}
              photoLg={post.photoLg}
            />

            <div className="lm-note-view__body">
              {post.isAd ? (
                <div className="lm-row" style={{ gap: 6 }}>
                  <AdBadge label={post.adLabel ?? "广告"} />
                </div>
              ) : null}
              <h1 className="lm-note-view__title">{post.title}</h1>
              {post.excerpt ? <p className="lm-note-view__text">{post.excerpt}</p> : null}
              {(post.tags?.length ?? 0) > 0 ? (
                <div className="lm-note-view__tags">
                  {post.tags?.map((t) => (
                    <Link key={t} href={searchHref(t)} className="lm-note-view__tag">
                      #{t}
                    </Link>
                  ))}
                </div>
              ) : null}
              {guess ? (
                <Link className="lm-guess-search" href={searchHref(guess)} aria-label={`猜你想搜：${guess}`}>
                  <IconSearch size={14} strokeWidth={2} />
                  <span>猜你想搜</span>
                  <span className="lm-guess-search__divider" aria-hidden />
                  <span className="lm-guess-search__q">{guess}</span>
                </Link>
              ) : null}

              {/* 关联预拼装型号（LEMO 专有入口，保持白卡观感） */}
              {linkedModel ? (
                <Link href={`/build/${linkedModel.id}`} className="lm-note-view__rel">
                  <div style={{ width: 56, flex: "none", borderRadius: 10, overflow: "hidden" }}>
                    <Cover cover={linkedModel.cover} ratio="1-1" artSize={24} />
                  </div>
                  <div className="lm-col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                    <span className="lm-meta">本帖关联的可预拼装型号</span>
                    <span className="lm-ellipsis-1" style={{ fontWeight: 600 }}>
                      {linkedModel.name}
                    </span>
                    <span className="lm-meta">
                      {linkedModel.integrity === "verified" ? "✓ 已验证数据" : "β 测试版数据"}
                      {linkedModel.estQuickMinutes
                        ? ` · 快速体验约 ${linkedModel.estQuickMinutes} 分钟`
                        : ""}
                    </span>
                  </div>
                  <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                    <IconChevronRight size={15} strokeWidth={2} />
                  </span>
                </Link>
              ) : null}
            </div>

            <div className="lm-note-view__meta">
              <span suppressHydrationWarning>
                {post.board} · {timeAgo(post.time)} · 浏览 {post.views ?? 0}
              </span>
            </div>
          </article>
        </ThreadSection>

        {/* 浏览上报（批次4：views 服务端计数，无渲染输出；mock 帖/未登录自动跳过） */}
        <PostViewTracker postId={post.id} />
      </div>
    </>
  );
}
