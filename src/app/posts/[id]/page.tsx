/**
 * 统一帖子详情页（路由草案 §10.3：/posts/[id]）
 * 广场与论坛共用同一帖子（同一 ID / 点赞 / 评论，规范 §08.1）。
 * 广告帖在详情页同样展示"广告/赞助"标识。
 *
 * 2026-11-24 B站详情页排版批：作者中心吸顶顶栏（PostHead：返回/头像名/关注/
 * 分享/⋮菜单）+ 主楼（头像左+内容右）+ 评论/赞双 tab（ThreadSection）+
 * 吸底输入栏计数簇（QuickReplyBar）。旧贴吧楼号/内嵌互动条退役。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import AvatarLink from "@/components/ui/AvatarLink";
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
      <div className="lm-page lm-page--thread">
        {/* 帖子流面板：主楼（头像左+内容右）作为 children 进 ThreadSection，
            回复楼由它自己渲染（B站语言：无楼号、楼主徽章保留） */}
        <ThreadSection
          postId={post.id}
          postAuthorId={post.authorId}
          initialComments={post.comments ?? []}
          initialLikes={post.likes ?? 0}
        >
          <article className="lm-thread__floor">
            <AvatarLink
              handle={post.authorHandle}
              name={post.authorName}
              cover={post.authorAvatar}
              size={40}
              artSize={18}
            />
            <div className="lm-thread__content">
              <div className="lm-row" style={{ gap: 8 }}>
                <span className="lm-badge lm-badge--neutral">{post.board}</span>
                {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
              </div>
              <h1 className="lm-thread__title">{post.title}</h1>
              {/* 图片区（批次13③/14：单图限高 + 1080x0 详情档 + YARL 灯箱；多图缩略条遍历）
                  key=帖子 id：防跨帖复用组件实例带上一篇索引 */}
              <PostGallery
                key={post.id}
                covers={post.covers ?? []}
                photos={post.photos}
                photoFull={post.photoFull}
                photoLg={post.photoLg}
              />
              {post.excerpt ? <p className="lm-thread__bodytext">{post.excerpt}</p> : null}
              {(post.tags?.length ?? 0) > 0 ? (
                <div className="lm-thread__tags">
                  {post.tags.map((t) => (
                    <span key={t} className="lm-badge lm-badge--neutral">
                      #{t}
                    </span>
                  ))}
                </div>
              ) : null}
              <span className="lm-meta">
                {timeAgo(post.time)} · 浏览 {post.views ?? 0}
              </span>

              {/* 关联预拼装型号 */}
              {linkedModel ? (
                <Link
                  href={`/build/${linkedModel.id}`}
                  className="lm-card lm-row"
                  style={{ gap: 12, padding: 12 }}
                >
                  <div style={{ width: 64, flex: "none", borderRadius: 10, overflow: "hidden" }}>
                    <Cover cover={linkedModel.cover} ratio="1-1" artSize={26} />
                  </div>
                  <div className="lm-col" style={{ gap: 2, minWidth: 0 }}>
                    <span className="lm-field__label">本帖关联的可预拼装型号</span>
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
          </article>
        </ThreadSection>

        {/* 浏览上报（批次4：views 服务端计数，无渲染输出；mock 帖/未登录自动跳过） */}
        <PostViewTracker postId={post.id} />
      </div>
    </>
  );
}
