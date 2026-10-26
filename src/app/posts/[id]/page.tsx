/**
 * 统一帖子详情页（路由草案 §10.3：/posts/[id]）
 * 广场与论坛共用同一帖子（同一 ID / 点赞 / 评论，规范 §08.1）。
 * 广告帖在详情页同样展示"广告/赞助"标识。
 *
 * 2026-10-24 贴吧化收口：**正文区不再是一堆散装区块，而是帖子流里的显式 1 楼**
 * （`.lm-thread__floor`，与回复楼同构），整条流由 ThreadSection 出面板；
 * 桌面 ≥960 因此自动获得贴吧 PC 的左侧作者竖栏，移动端仍是横排作者头。
 * 页头只留「板块/广告标识 + 标题」两行，阅读列宽见 `.lm-page--thread`。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import AvatarLink from "@/components/ui/AvatarLink";
import TopBar from "@/components/ui/TopBar";
import { AdBadge } from "@/components/ui/Badges";
import { IconChevronRight } from "@/components/ui/Icons";
import PostActions from "@/features/feed/PostActions";
import PostGallery from "@/features/feed/PostGallery";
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
      <div className="lm-page lm-page--thread">
        {/* 板块 + 广告标识 */}
        <div className="lm-row" style={{ gap: 8 }}>
          <span className="lm-badge lm-badge--neutral">{post.board}</span>
          {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
        </div>

        <h1 className="lm-thread__title">{post.title}</h1>

        {/* 帖子流面板：主楼作为 children 进 ThreadSection 当**显式 1 楼**，回复楼由它自己
            渲染并从 2 起编号（楼号语义与改前一致，只是第 1 楼现在看得见、且与回复楼同构） */}
        <ThreadSection
          postId={post.id}
          postAuthorId={post.authorId}
          initialComments={post.comments ?? []}
        >
          <article className="lm-thread__floor">
            {/* 作者头与回复楼同构（桌面端因此共用左侧竖栏）。头像与名字是同一个入口，
                AvatarLink 按 handle 有无决定成链或退回不可点占位：mock/离线帖拿不到
                handle，硬链出去就是 /u/undefined 坏链 */}
            <div className="lm-thread__head">
              <AvatarLink
                handle={post.authorHandle}
                name={post.authorName}
                cover={post.authorAvatar}
                size={40}
                artSize={18}
              />
              <div className="lm-thread__author-col">
                <div className="lm-thread__namerow">
                  {/* 批次9：作者 handle 富化后名字可点（贴吧式作者链 /u/[handle]） */}
                  {post.authorHandle ? (
                    <Link href={`/u/${post.authorHandle}`} className="lm-thread__author">
                      {post.authorName}
                    </Link>
                  ) : (
                    <span className="lm-thread__author">{post.authorName}</span>
                  )}
                  <span className="lm-badge lm-badge--op">楼主</span>
                </div>
                <span className="lm-meta">
                  {timeAgo(post.time)} · 浏览 {post.views ?? 0}
                </span>
              </div>
              <span className="lm-thread__no">1楼</span>
            </div>

            <div className="lm-thread__main">
              {/* 图片区（批次13③ 建立；批次14 贴吧式整改：单图限高自适应 + 1080x0
                  详情档 + YARL 灯箱；批次14 多图：photos 驱动首图大图 + 缩略条 + 灯箱遍历） */}
              {/* key=帖子 id：图片区内部有「当前第 N 张 / 灯箱开合」状态，跨帖复用
                  组件实例时会把上一篇的索引带过来（safeIdx 只会 clamp 到末张） */}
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
