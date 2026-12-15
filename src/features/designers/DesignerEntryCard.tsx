"use client";

/**
 * 创作者卡片（Batch 03A 统一组件）——/designers 与改件发现页「设计师」tab 共用。
 *
 * 设计口径（闲鱼的发现效率 + 小红书的内容展示）：
 * - 第一行：头像 + 昵称 + 现有认证标识 + 关注（头像/昵称进公开主页；关注按钮独立交互，
 *   整张卡不是链接，所以点关注不会跳页）；
 * - 第二行：公开作品数 + 简介（单行截断，长简介不换行撑高）；
 * - 第三行：最多 3 件代表作（服务端聚合已按创建时间倒序给出，不额外发请求、不伪造）；
 *   三图横向、4px 小圆角，点图进改件详情；没有代表作时不占位、不造假图；
 * - 轻量分隔线，无卡片阴影；两处入口只差信息密度（compact 隐藏代表作行）。
 *
 * 权限/统计口径全部来自现有服务端聚合（只统计已发布作品、无公开作品的不进列表）；
 * 本组件不新增任何查询。
 */
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import { VerifyBadge } from "@/components/ui/Badges";
import Cover from "@/components/ui/Cover";
import FollowButton from "@/features/profile/FollowButton";
import { modPartCover } from "@/features/modparts/ModPartCard";
import type { ModPartDesigner } from "@/lib/api";
import type { ModPart } from "@/lib/types";

export type CreatorCardDesigner = ModPartDesigner & {
  /** 代表作（≤3，服务端聚合已截断）；compact 密度不渲染 */
  works?: ModPart[];
};

export default function DesignerEntryCard({
  designer,
  compact = false,
}: {
  designer: CreatorCardDesigner;
  /** 紧凑密度：发现页设计师 tab 用（不渲染代表作行，其余结构与索引页一致） */
  compact?: boolean;
}) {
  const works = designer.works ?? [];
  const avatarSize = compact ? 44 : 48;
  return (
    <article
      className={compact ? "lm-designers__entry lm-designers__entry--compact" : "lm-designers__entry"}
      aria-label={`创作者：${designer.name}`}
    >
      <div className="lm-designers__row">
        <AvatarLink
          handle={designer.handle}
          name={designer.name}
          cover={designer.avatar}
          size={avatarSize}
          artSize={compact ? 24 : 26}
        />
        <div className="lm-designers__text">
          <div className="lm-designers__nameline">
            {designer.handle ? (
              <Link
                href={`/u/${encodeURIComponent(designer.handle)}`}
                className="lm-designers__name lm-ellipsis-1"
              >
                {designer.name}
              </Link>
            ) : (
              <span className="lm-designers__name lm-ellipsis-1">{designer.name}</span>
            )}
            {/* 只展示服务端已有的 official 标记；不为普通创作者虚构认证 */}
            {designer.official ? <VerifyBadge className="lm-designers__verify" /> : null}
          </div>
          <div className="lm-designers__meta">
            <span className="lm-designers__works-count">{designer.worksCount} 件公开作品</span>
            {designer.bio ? <span className="lm-designers__bio lm-ellipsis-1">· {designer.bio}</span> : null}
          </div>
        </div>
        <span className="lm-designers__follow">
          <FollowButton profileUserId={designer.id} compact />
        </span>
      </div>

      {!compact && works.length ? (
        <div className="lm-designers__works">
          {works.slice(0, 3).map((part) => (
            <Link
              key={part.id}
              href={`/mod-parts/${part.id}`}
              className="lm-designers__work"
              aria-label={`查看作品：${part.title}`}
            >
              <Cover cover={modPartCover(part)} ratio="1-1" artSize={30} />
            </Link>
          ))}
        </div>
      ) : null}
    </article>
  );
}
