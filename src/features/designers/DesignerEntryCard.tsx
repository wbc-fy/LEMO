"use client";

/**
 * 指南 04 单条设计师（概念图）：头像在左 → 名称 + 简介 · N 件作品 → 右侧关注；
 * 下一行是三张代表作（点图进作品详情）。条目下缘一条分割线（与 02 同一色值口径）。
 * 头像/名称进公开主页；无代表作不占位、不伪造图片。
 */
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import FollowButton from "@/features/profile/FollowButton";
import { modPartCover } from "@/features/modparts/ModPartCard";
import type { DesignerEntry } from "@/lib/api";

export default function DesignerEntryCard({ designer }: { designer: DesignerEntry }) {
  /* 「详情概览」= 简介第一段 + 作品数（概念图：原创机甲 · 28 件作品） */
  const intro = (designer.bio ?? "").split("·")[0].trim() || "设计师";
  return (
    <article className="lm-designers__entry">
      <div className="lm-designers__row">
        <AvatarLink
          handle={designer.handle}
          name={designer.name}
          cover={designer.avatar}
          size={44}
          artSize={24}
        />
        <div className="lm-designers__text">
          {designer.handle ? (
            <Link href={`/u/${encodeURIComponent(designer.handle)}`} className="lm-designers__name lm-ellipsis-1">
              {designer.name}
            </Link>
          ) : (
            <span className="lm-designers__name lm-ellipsis-1">{designer.name}</span>
          )}
          <span className="lm-meta lm-ellipsis-1">
            {intro} · {designer.worksCount} 件作品
          </span>
        </div>
        <span className="lm-designers__follow">
          <FollowButton profileUserId={designer.id} compact />
        </span>
      </div>

      {designer.works.length ? (
        <div className="lm-designers__works">
          {designer.works.map((part) => (
            <Link
              key={part.id}
              href={`/mod-parts/${part.id}`}
              className="lm-designers__work"
              aria-label={`查看作品：${part.title}`}
            >
              <Cover cover={modPartCover(part)} ratio="1-1" artSize={32} rounded />
            </Link>
          ))}
        </div>
      ) : null}
    </article>
  );
}
