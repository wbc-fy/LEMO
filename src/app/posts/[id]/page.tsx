/**
 * 统一帖子详情页（路由草案 §10.3：/posts/[id]）
 * 广场与论坛共用同一帖子（同一 ID / 点赞 / 评论，规范 §08.1）。
 * 广告帖在详情页同样展示"广告/赞助"标识。
 *
 * 两套语言（2026-11-30）：
 *   - 移动 <960：小红书语言 —— 白底通栏、图片轮播圆点、大标题/正文/#话题、
 *     「猜你想搜」、评论列表与吸底评论栏（样式在 thread.css 的移动基础段）。
 *   - 桌面 ≥960：保持原有 B站/贴吧语言 —— 白面板 + 作者头像左栏 + 评论/赞 tab，
 *     同一套 DOM 由 thread.css 的 ≥960 段还原（文字、圆点、"猜你想搜" 在桌面隐藏）。
 * 结构：作者栏（PostHead）→ 主楼（本文件的 .lm-note-view）→ 评论区（ThreadSection）。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconChevronRight } from "@/components/ui/Icons";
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

const searchHref = (q: string) => `/search?q=${encodeURIComponent(q)}`;

export default async function PostPage({ params }: Props) {
  const { id } = await params;
  const post = await getPostById(id);
  if (!post) notFound();

  /* 关联的可预拼装型号（浏览→发现模型→预拼装 行动闭环） */
  const linkedModel = post.linkedModelId
    ? await getBuildModelDetail(post.linkedModelId)
    : undefined;

  return (
    <>
      <PostHead post={post} />
      <div className="lm-page lm-page--thread lm-v31-post">
        <ThreadSection
          postId={post.id}
          postAuthorId={post.authorId}
          initialComments={post.comments ?? []}
          initialLikes={post.likes ?? 0}
        >
          <article className="lm-note-view">
            {/* 桌面：主楼左侧作者头像（移动端由顶栏承载，CSS 隐藏） */}
            <div className="lm-note-view__avatar">
              <AvatarLink
                handle={post.authorHandle}
                name={post.authorName}
                cover={post.authorAvatar}
                size={40}
                artSize={18}
              />
            </div>

            <div className="lm-note-view__main">
              <div className="lm-note-view__badges">
                {/* 桌面保留板块徽章；移动端板块并入 meta 行 */}
                <span className="lm-badge lm-badge--neutral lm-note-view__board">{post.board}</span>
                {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
              </div>

              <h1 className="lm-note-view__title">{post.title}</h1>

              {/* 图片区（单图限高 / 多图圆点 + 灯箱；桌面恢复缩略条） */}
              <PostGallery
                key={post.id}
                covers={post.covers ?? []}
                photos={post.photos}
                photoFull={post.photoFull}
                photoLg={post.photoLg}
              />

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

              {/* 关联预拼装型号（LEMO 专有入口） */}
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

              <div className="lm-note-view__meta">
                {/* 小红书详情页 meta 行只有时间（板块徽章只在桌面显示） */}
                <span suppressHydrationWarning>
                  {timeAgo(post.time)} · 浏览 {post.views ?? 0}
                </span>
              </div>
            </div>
          </article>
        </ThreadSection>

        {/* 浏览上报（批次4：views 服务端计数，无渲染输出；mock 帖/未登录自动跳过） */}
        <PostViewTracker postId={post.id} />
      </div>
    </>
  );
}
