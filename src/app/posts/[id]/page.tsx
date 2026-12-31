import { toolsOnly } from "@/lib/api/core/site-routing";
/**
 * 统一帖子详情页（路由草案 §10.3：/posts/[id]）
 * 广场与论坛共用同一帖子（同一 ID / 点赞 / 评论，规范 §08.1）。
 * 广告帖在详情页同样展示"广告/赞助"标识。
 *
 * 手机通栏阅读，桌面居中阅读并保留吸顶的评论与赞导航。作者头像统一在顶部展示。
 * 结构：作者栏（PostHead）→ 主楼（本文件的 .lm-note-view）→ 评论区（ThreadSection）。
 */
import ClaimLink from "@/features/copyright/ClaimLink";
import { findCommunityPost } from "@/lib/communityLinks";
import CommunityArticle from "@/components/post/CommunityArticle";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconChevronRight, IconSearch } from "@/components/ui/Icons";
import CollectionTagLinks from "@/features/cabinet/CollectionTagLinks";
import { kitsByIds } from "@/lib/api/kits/search";
import { readSelection } from "@/lib/siteTags";
import NoteBody from "@/components/post/NoteBody";
import PostGallery from "@/features/feed/PostGallery";
import PostHead from "@/features/feed/PostHead";
import { postFeatures } from "@/lib/discovery";
import PostViewTracker from "@/features/feed/PostViewTracker";
import { cache, Suspense } from "react";
import AuthorNotes from "@/features/feed/AuthorNotes";
import ThreadSection from "@/features/feed/ThreadSection";
import { getBuildModelDetail, getPostById } from "@/lib/api";
import { timeAgo } from "@/lib/utils";
import { internationalEdition, isPublicationId } from "@/lib/config";
import { PublicationDetail } from "@/features/edition/PublicationNotes";

interface Props {
  params: Promise<{ id: string }>;
}

// 标题与正文共享本次渲染的读取，不跨请求缓存可见性或作者信息。
const loadPost = cache(getPostById);

/* 页面标题取自帖子标题（服务端渲染） */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (toolsOnly) return {};
  const { id } = await params;
  if (internationalEdition && isPublicationId(id)) return { title: "笔记详情", robots: { index: false, follow: false } };
  const article = findCommunityPost(id);
  if (article) return { title: article.title };
  const post = await loadPost(id);
  return { title: post?.title ?? "帖子详情" };
}

/** 站内搜索落点（首页读取 ?q= 后自动展开搜索框并过滤） */
const searchHref = (q: string) => `/?q=${encodeURIComponent(q)}`;

export default async function PostPage({ params }: Props) {
  if (toolsOnly) return null;
  const { id } = await params;
  if (internationalEdition && isPublicationId(id)) {
    if (!/^pub_[0-9a-f]{32}$/.test(id)) notFound();
    return <PublicationDetail key={id} id={id} />;
  }
  const article = findCommunityPost(id);
  if (article) return <CommunityArticle item={article} />;
  const post = await loadPost(id);
  if (!post) notFound();

  /* 「猜你想搜」：取第一个话题；没有话题退回板块名；广场无话题再退「模型」。
     2026-12-03 修：原逻辑在「广场 + 无话题」时返回空串，整个胶囊消失——小红书
     这行是常驻部件，空数据也该给一个可点的泛化检索词，不能整块少一块。 */
  const guess =
    post.tags?.[0] ||
    (post.board && post.board !== "广场" ? post.board : "") ||
    "模型";

  return (
    <>
      <PostHead post={post} />
      <div className="lm-page lm-page--thread">
        <ThreadSection
          key={post.id}
          postId={post.id}
          postAuthorId={post.authorId}
          recommendations={post.authorHandle && !post.isAd ? (
            <Suspense fallback={null}><AuthorNotes post={post} /></Suspense>
          ) : null}
          initialComments={post.comments ?? []}
          initialLikes={post.likes ?? 0}
          initialFavorites={post.favorites ?? 0}
        >
          <article className="lm-note-view">
            <div className="lm-note-view__main">
              <div className="lm-note-view__badges">
                {/* 桌面保留板块徽章，手机只显示广告标识 */}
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

              <NoteBody text={post.excerpt} tags={post.tags}
                siteTags={<CollectionTagLinks model={{ id: post.id, ...readSelection(post.siteTags) }} />}
              />

              {guess && !post.kitId && !post.siteTags?.some(tag => tag.startsWith("乐模 型号/kit:")) ? (
                <Link className="lm-guess-search" href={searchHref(guess)} aria-label={`猜你想搜：${guess}`}>
                  <IconSearch size={14} strokeWidth={2} />
                  <span>猜你想搜</span>
                  <span className="lm-guess-search__divider" aria-hidden />
                  <span className="lm-guess-search__q">{guess}</span>
                </Link>
              ) : null}

              {post.kitId && (
                <div className="lm-note-kit">
                  <Link className="lm-kit-row" href={"/kits/" + encodeURIComponent(post.kitId)}>
                    <span><Suspense fallback="关联模型"><KitName id={post.kitId} /></Suspense></span>
                    <IconChevronRight size={16} />
                  </Link>
                  <Link className="lm-btn lm-btn--soft lm-btn--sm" href={"/publish?kit=" + encodeURIComponent(post.kitId)}>发同款</Link>
                </div>
              )}
              {/* 关联预拼装型号（LEMO 专有入口） */}
              {post.linkedModelId && (
                <Suspense fallback={null}><RelatedBuild id={post.linkedModelId} /></Suspense>
              )}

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
        {post.board==="广场"&&<ClaimLink kind="posts" target={post.id}/>}
        <PostViewTracker postId={post.id} features={post.isAd ? [] : postFeatures(post)} />
      </div>
    </>
  );
}

// 关联资料单独流式返回，正文和首图不等待型号查询。
async function KitName({ id }: { id: string }) {
  const kit = await kitsByIds([id]).then(rows => rows[0]).catch(() => undefined);
  return kit?.name || "关联模型";
}

async function RelatedBuild({ id }: { id: string }) {
  const linkedModel = await getBuildModelDetail(id);
  if (!linkedModel) return null;
  return (
    <Link href={`/build/${linkedModel.id}`} className="lm-note-view__rel">
      <div style={{ width: 56, flex: "none", borderRadius: "var(--lemo-radius-content-card)", overflow: "hidden" }}>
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
  );
}
