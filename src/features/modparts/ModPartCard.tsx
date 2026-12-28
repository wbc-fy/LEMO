import { memo } from "react";
import Link from "next/link";
import { LicenseBadge, VerifyBadge } from "@/components/ui/Badges";
import Cover from "@/components/ui/Cover";
import { IconHeart } from "@/components/ui/Icons";
import { formatCount } from "@/lib/utils";
import { modPartCoverPalette } from "@/lib/config";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import type { CoverStyle, ModPart } from "@/lib/types";

/**
 * 改件卡沿用 NoteCard 结构，探索页单独对齐模型库图鉴。
 * ModPart 无 cover 列：封面按 id 稳定哈希从 config 渐变池取对 +
 * 效果图首图 url（img 失败回落渐变是 Cover 的契约，弱网不破图）。
 *
 * 变体（Batch 01，2026-12-08）：
 * - default    ：既有页面（搜索/喜欢/收藏/展柜/公开主页）原样不变
 * - discovery   ：指南 03 发现页专用——类型角标上封面，创作者行带头像，
 *                 点赞数右对齐；样式全部由 modparts-discovery.css 以
 *                 `.lm-discovery` 作用域收口，不污染其他消费点
 */

/** id → 稳定渐变对（SSR/CSR 同函数同结果，无水合闪烁；哈希法同 NoteCard.pickRatio） */
export function modPartCover(part: ModPart): CoverStyle {
  let h = 0;
  for (let i = 0; i < part.id.length; i++) h = (h * 31 + part.id.charCodeAt(i)) >>> 0;
  const gradient = modPartCoverPalette[h % modPartCoverPalette.length];
  const url = part.effectPhotos[0]?.url || undefined;
  return { gradient, ...(url ? { url } : {}), ...(part.coverFocus ? { focus: part.coverFocus } : {}) };
}

function ModPartCard({
  part,
  fit,
  showLiked = false,
  showLikeCount = false,
  typeLabel,
  variant = "default",
}: {
  part: ModPart & { searchFit?: string };
  fit?: string;
  showLiked?: boolean;
  /** 指南 03 列表：始终显示点赞数（含 0），与概念图一致 */
  showLikeCount?: boolean;
  /** 发现页轻量类型标识（3D 体验 / 图文展示）：default 落作者行，discovery 落封面左上角 */
  typeLabel?: string;
  /** 见文件头：只改发现页，其他页面 DOM 不变 */
  variant?: "default" | "discovery";
}) {
  const matched = fit?.startsWith("展柜适配");
  const pieces = part.pieceCount ?? 0;
  const photoCount = part.effectPhotos.length;
  const demo = part.effectPhotos[0]?.url.startsWith("/demo-parts/");
  const discovery = variant === "discovery";
  /* Batch 02C 角标降噪：只有**真能预览**的 3D 作品才上「3D 体验」角标（canPreviewModPart 与详情页
     同一判据：加工中 / 失败 / 无模型文件都不算）。普通图文作品不再默认挂「图文展示」，
     类型语义仍留在 aria-label 里给读屏器。 */
  const previewable = canPreviewModPart(part);
  /* 无障碍名带上作品类型：类型在 discovery 下是封面上的角标文字，
     而 aria-label 会覆盖链接内的可读文本——不写进去读屏器就听不到「3D 体验 / 图文展示」 */
  const a11yLabel = typeLabel ? `查看改件：${part.title}（${typeLabel}）` : `查看改件：${part.title}`;
  return (
    <Link
      prefetch={false}
      href={`/mod-parts/${part.id}`}
      className={discovery ? "lm-note lm-note--discovery" : "lm-note"}
      aria-label={a11yLabel}
      aria-description={part.searchFit ?? (fit ? [part.category, fit].filter(Boolean).join("，") : undefined)}
    >
      <div className="lm-part-visual" style={{ position: "relative" }}>
        {/* 类型角标：作品状态（3D 体验）属于封面属性，移到封面上给作者行腾出宽度；
            图文作品不再有角标（Batch 02C 降噪），仅 3D 可体验作品保留轻量标识 */}
        {discovery && typeLabel && previewable ? (
          <span className="lm-corner-badge">
            <span className="lm-badge lm-note__kind">{typeLabel}</span>
          </span>
        ) : null}
        {photoCount > 1 ? (
          <span className="lm-corner-badge lm-corner-badge--right" aria-hidden>
            <span className="lm-badge lm-badge--neutral">{photoCount} 图</span>
          </span>
        ) : null}
        <Cover cover={modPartCover(part)} ratio="4-5" artSize={44} />
        {demo && <span className="lm-part-demo">AI 示意</span>}
        {!photoCount && <div className="lm-part-sheet" aria-hidden>
          <small>{fit || part.fitText ? "适配机体" : "改件设计"}</small>
          <strong>{fit || part.fitText || part.title}</strong>
          <small>{previewable ? "支持 3D 体验" : "暂无效果图"}</small>
        </div>}
      </div>
      <div className="lm-note__body">
        <div className="lm-note__title lm-ellipsis-2">
          {discovery && <span className="lm-part-label">{part.category || "改件"}</span>}
          {part.title}
        </div>
        {!discovery && part.searchFit && <div className="lm-kit-spec">{part.searchFit}</div>}
        {discovery && ((fit && photoCount > 0) || pieces > 0) && (
          <div className="lm-kit-spec" data-owned={matched || undefined}>
            {pieces > 0 && <span className="lm-part-pieces">{pieces} 个分件</span>}
            {photoCount > 0 && <span className="lm-ellipsis-1">{fit}</span>}
          </div>
        )}
        <div className="lm-note__author lm-part-byline">
          {/* 创作者头像：移动端每位创作者一行，桌面端由 feed-desktop.css 统一隐藏 */}
          {discovery ? (
            <span className="lm-note__avatar" aria-hidden>
              <Cover cover={part.authorAvatar} height={18} artSize={10} />
            </span>
          ) : null}
          <span className="lm-note__name lm-ellipsis-1">{part.authorName || "设计师"}</span>
          {part.authorOfficial ? <VerifyBadge /> : null}
          {!discovery && typeLabel ? <span className="lm-note__type">{typeLabel}</span> : null}
          {showLikeCount ? (
            <span className="lm-note__like" aria-label={`${part.likeCount ?? 0} 个赞`}>
              <IconHeart size={13} /> {formatCount(part.likeCount ?? 0)}
            </span>
          ) : showLiked ? (
            <span className="lm-note__like" style={{ color: "var(--lemo-primary)" }} aria-label={`已喜欢，${part.likeCount ?? 0} 个赞`}>
              <IconHeart size={13} filled /> {formatCount(part.likeCount ?? 0)}
            </span>
          ) : previewable ? <LicenseBadge license={part.license} /> : null}
        </div>
      </div>
    </Link>
  );
}

export default memo(ModPartCard);
