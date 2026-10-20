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
import { IconChevronRight } from "@/components/ui/Icons";
import PostActions from "@/features/feed/PostActions";
import PostManage from "@/features/feed/PostManage";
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
            <span style={{ fontWeight: 600, fontSize: 14 }}>
              {/* 批次9：作者 handle 富化后名字可点（贴吧式作者链 /u/[handle]） */}
              {post.authorHandle ? (
                <Link href={`/u/${post.authorHandle}`} style={{ color: "inherit", textDecoration: "none" }}>
                  {post.authorName}
                </Link>
              ) : (
                post.authorName
              )}
            </span>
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

        {/* 互动条：点赞/分享/举报（批次6③：authorId 供本人帖隐藏举报入口） */}
        <PostActions
          postId={post.id}
          initialLikes={post.likes}
          /* 批次9：回复数吃服务端权威 repliesCount（修复只算内嵌 mock 数组的 bug）；
             离线回落内嵌长度 */
          commentCount={post.repliesCount ?? post.comments?.length ?? 0}
          authorId={post.authorId}
        />

        {/* 本人管理入口（批次3：编辑/删除；客户端按会话身份门控，非本人不渲染） */}
        <PostManage post={post} />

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

        {/* 评论区（批次9 楼层化：楼层/楼中楼/只看楼主/吸底快速回复栏；
            批次3 独立集合 + 批次4 realtime 语义平移进 ThreadSection） */}
        <ThreadSection
          postId={post.id}
          postAuthorId={post.authorId}
          initialComments={post.comments ?? []}
        />

        {/* 浏览上报（批次4：views 服务端计数，无渲染输出；mock 帖/未登录自动跳过） */}
        <PostViewTracker postId={post.id} />
      </div>
    </>
  );
}
