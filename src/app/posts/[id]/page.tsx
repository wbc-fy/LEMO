/**
 * 统一帖子详情页（路由草案 §10.3：/posts/[id]）
 * 广场与论坛共用同一帖子（同一 ID / 点赞 / 评论，规范 §08.1）。
 * 广告帖在详情页同样展示"广告/赞助"标识。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { AdBadge } from "@/components/ui/Badges";
import { IconChevronRight, IconComment } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import PostActions from "@/features/feed/PostActions";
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
      <TopBar title="帖子详情" showBack backHref="/" />
      <div className="lm-page lm-col" style={{ gap: 16 }}>
        {/* 板块 + 广告标识 */}
        <div className="lm-row" style={{ gap: 8 }}>
          <span className="lm-badge lm-badge--neutral">{post.board}</span>
          {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
        </div>

        <h1 style={{ fontSize: 21, fontWeight: 800, lineHeight: 1.35 }}>{post.title}</h1>

        {/* 作者行 */}
        <div className="lm-row" style={{ gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
            <Cover cover={post.authorAvatar} height={40} emojiSize={18} />
          </div>
          <div className="lm-col" style={{ gap: 0 }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{post.authorName}</span>
            <span className="lm-meta">
              {timeAgo(post.time)} · 浏览 {post.views ?? 0}
            </span>
          </div>
        </div>

        {/* 图片区（渐变占位封面；正式版按可见尺寸请求压缩图并懒加载） */}
        {(post.covers?.length ?? 0) > 0 ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: post.covers.length === 1 ? "1fr" : "repeat(2, 1fr)",
              gap: 8,
            }}
          >
            {post.covers.map((c, i) => (
              <div key={i} style={{ borderRadius: 12, overflow: "hidden" }}>
                <Cover cover={c} ratio={post.covers.length === 1 ? "16-9" : "1-1"} emojiSize={44} />
              </div>
            ))}
          </div>
        ) : null}

        {/* 正文摘要 */}
        {post.excerpt ? (
          <p style={{ lineHeight: 1.8, color: "var(--lemo-text)" }}>{post.excerpt}</p>
        ) : null}

        {/* 标签 */}
        {(post.tags?.length ?? 0) > 0 ? (
          <div className="lm-row" style={{ flexWrap: "wrap", gap: 6 }}>
            {post.tags.map((t) => (
              <span key={t} className="lm-badge lm-badge--neutral">#{t}</span>
            ))}
          </div>
        ) : null}

        {/* 互动条：点赞/分享/举报 */}
        <PostActions postId={post.id} initialLikes={post.likes} commentCount={post.comments?.length ?? 0} />

        {/* 关联预拼装型号 */}
        {linkedModel ? (
          <Link href={`/build/${linkedModel.id}`} className="lm-card lm-row" style={{ gap: 12, padding: 12 }}>
            <div style={{ width: 64, flex: "none", borderRadius: 10, overflow: "hidden" }}>
              <Cover cover={linkedModel.cover} ratio="1-1" emojiSize={26} />
            </div>
            <div className="lm-col" style={{ gap: 2, minWidth: 0 }}>
              <span className="lm-field__label">本帖关联的可预拼装型号</span>
              <span className="lm-ellipsis-1" style={{ fontWeight: 600 }}>{linkedModel.name}</span>
              <span className="lm-meta">
                {linkedModel.integrity === "verified" ? "✓ 已验证数据" : "β 测试版数据"}
                {linkedModel.estQuickMinutes ? ` · 快速体验约 ${linkedModel.estQuickMinutes} 分钟` : ""}
              </span>
            </div>
            <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
              <IconChevronRight size={15} strokeWidth={2} />
            </span>
          </Link>
        ) : null}

        {/* 评论区 */}
        <section className="lm-col" style={{ gap: 10 }}>
          <h2 className="lm-section-title">评论（{post.comments?.length ?? 0}）</h2>
          {post.comments?.length ? (
            post.comments.map((c) => (
              <div key={c.id} className="lm-panel" style={{ padding: 12 }}>
                <div className="lm-row--between">
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{c.authorName}</span>
                  <span className="lm-meta">{timeAgo(c.time)}</span>
                </div>
                <p className="lm-muted" style={{ fontSize: 14, marginTop: 4 }}>{c.text}</p>
              </div>
            ))
          ) : (
            <EmptyState icon={<IconComment size={40} strokeWidth={1.5} />} text="还没有评论，来说说你的看法" />
          )}
          {/* 评论输入（演示版：后端接入后开放） */}
          <input className="lm-input" placeholder="演示版：评论功能将在后端接入后开放" disabled aria-label="评论输入框" />
        </section>
      </div>
    </>
  );
}
