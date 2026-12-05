"use client";

/**
 * 官方主页列表行（指南 07 概念图：方形缩略图 + 标题 + 「日期 · 类型」两行）。
 * 动态行整行进详情；公告行没有图片数据就用手持喇叭底托，不伪造缩略图。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { IconMegaphone } from "@/components/ui/Icons";
import type { Post } from "@/lib/types";
import { formatDate } from "@/lib/utils";

export function OfficialPostRow({ post }: { post: Post }) {
  return (
    <Link href={`/posts/${encodeURIComponent(post.id)}`} className="lm-official__row">
      <span className="lm-official__thumb">
        <Cover cover={post.covers[0] ?? { gradient: ["#e6eaf0", "#f2f5f8"] }} ratio="1-1" artSize={24} />
      </span>
      <span className="lm-official__row-body">
        <span className="lm-official__row-title lm-ellipsis-1">{post.title || "无标题"}</span>
        <span className="lm-official__row-meta">
          {formatDate(post.time)} · {post.kind === "gallery" ? "图文" : "动态"}
        </span>
      </span>
    </Link>
  );
}

export function OfficialNoticeRow({ title, date }: { title: string; date: string }) {
  return (
    <div className="lm-official__row lm-official__row--notice">
      <span className="lm-official__notice-badge" aria-hidden>
        <IconMegaphone size={14} />
      </span>
      <span className="lm-official__row-body">
        <span className="lm-official__row-title lm-ellipsis-1">{title}</span>
        <span className="lm-official__row-meta">{date} · 公告</span>
      </span>
    </div>
  );
}
