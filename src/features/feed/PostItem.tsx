/**
 * 论坛帖子行（批次11 贴吧紧凑行，规范 §05.1；样式段 thread-list.css）
 * 标题行 = [顶][精][图文] 前缀徽章 + 单行加粗标题（贴吧列表密度：不再展示摘要行）；
 * 左下 = 24px 头像 + 作者 + 最后回复时间（批次9 顶帖钩子后 = 真实活跃时间）；
 * 右侧数字列 = 回复数 / 浏览数两行小字（同规格，列表首显浏览数）；64px 缩略图保留。
 * 论坛流内不出现商业广告（广告帖由 api 层过滤；官方主页复用本组件时广告帖
 * 自动带 AdBadge——标识任何位置必显，规范 §08.2）。
 * 整行单 Link：作者名不再单独成链（嵌套 <a> 非法 HTML；作者主页入口在
 * 详情页楼层区与 /u/[handle]，批次9 已铺）。
 * 消费点（批次11 grep 实证）：HomeTabs 论坛面板（经 ForumFeedLoader）+
 * 官方主页发布内容列表；广场走 NoteCard 不经本组件（零回归）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import type { Post } from "@/lib/types";
import { formatCount, timeAgo } from "@/lib/utils";

export default function PostItem({ post }: { post: Post }) {
  if (!post) return null;
  // 回复数：服务端权威列优先（批次9），离线 mock 回落内嵌数组长度（详情页同款判定）
  const replies = post.repliesCount ?? post.comments?.length ?? 0;
  return (
    <Link
      href={`/posts/${post.id}`}
      className="lm-card lm-card--pad lm-postrow"
      /* 首屏性能：论坛列表一页 20 行，自动 prefetch 会连发 20 条详情 RSC/chunk 请求
         （见 NoteCard 同处说明）；点开时再取，优先保住列表首屏。 */
      prefetch={false}
      aria-label={`查看帖子：${post.title}`}
    >
      <div className="lm-postrow__main">
        <div className="lm-postrow__title">
          {post.pinned ? <span className="lm-badge lm-badge--danger">顶</span> : null}
          {post.essence ? <span className="lm-badge lm-badge--warning">精</span> : null}
          {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
          {post.kind === "text" ? null : <span className="lm-badge lm-badge--info">图文</span>}
          <span className="lm-ellipsis-1">{post.title}</span>
        </div>
        <div className="lm-postrow__meta">
          <span className="lm-postrow__avatar">
            <Cover cover={post.authorAvatar} height={24} artSize={12} />
          </span>
          <span className="lm-ellipsis-1">{post.platformSample && <span className="lm-meta">平台示例 · </span>}{post.authorName}</span>
          <span style={{ flex: "none" }} suppressHydrationWarning>{timeAgo(post.lastReplyTime)}</span>
        </div>
      </div>
      {/* 首图缩略（图文帖） */}
      {post.covers?.[0] ? (
        <div className="lm-postrow__thumb">
          <Cover cover={post.covers[0]} ratio="1-1" artSize={24} />
        </div>
      ) : null}
      <div className="lm-postrow__nums">
        <span className="lm-postrow__replies">{formatCount(replies)} 回复</span>
        <span className="lm-postrow__views">{formatCount(post.views)} 浏览</span>
      </div>
    </Link>
  );
}
