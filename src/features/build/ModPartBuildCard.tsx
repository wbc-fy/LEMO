"use client";

/**
 * 预拼装型号卡片同款视觉的改件卡（M0-c：改件并入预拼装「全部」，
 * 王睿令「沿用之前预拼装的卡片设计」）。与 ModelCard 的差异只在信息位：
 * 角标=授权档、meta=设计师/适配机体/分件数/效果图数（11-16 换改件语义，去品类）；
 * 无收藏星与拼装进度（改件不是可拼对象）。
 */
import { fitLabel } from "@/lib/modPartFits";
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { LicenseBadge } from "@/components/ui/Badges";
import { modPartCover } from "@/features/modparts/ModPartCard";
import type { Kit, ModPart } from "@/lib/types";

export default function ModPartBuildCard({
  part,
  kits,
  onExperience,
}: {
  part: ModPart;
  kits: Kit[];
  /** M2-a：有模型文件的改件给「体验」入口（支架摆位浮层）；不传 = 纯卡片（零回归） */
  onExperience?: (id: string) => void;
}) {
  const kitNames = part.kitIds
    .map((id) => kits.find((k) => k.id === id)?.name)
    .filter(Boolean) as string[];
  // 适配信息自填文本优先（11-16 王睿令），空才回落旧链接表拼名
  const fitNames = [...(part.fitScopes ?? []).map(fitLabel), ...(part.fitText
    ? part.fitText.split(/[,，、;；]+/).map((s) => s.trim()).filter(Boolean)
    : kitNames)];
  const kitText =
    fitNames.length === 0
      ? "适配机体未标注"
      : fitNames.length <= 2
        ? `适配：${fitNames.join("、")}`
        : `适配：${fitNames.slice(0, 2).join("、")} 等 ${fitNames.length} 项`;
  return (
    <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      {/* 11-16 修「改件卡没圆角」：本层须为 flex column，Link.lm-card 才是 flex item
          被 blockify；否则 Link 保持 inline，inline 盒的 overflow:hidden+radius 不裁切
          → 封面方角（型号卡 Link 是直接 flex item 故一直圆角）。flex:1 同时保网格等高。 */}
      <div style={{ position: "relative", display: "flex", flexDirection: "column", flex: 1 }}>
        <Link href={`/mod-parts/${part.id}`} className="lm-card" style={{ flex: 1 }} aria-label={`查看改件：${part.title}`}>
          <div style={{ position: "relative" }}>
            <span className="lm-corner-badge">
              <LicenseBadge license={part.license} />
            </span>
            <Cover cover={modPartCover(part)} ratio="4-5" artSize={44} />
          </div>
          <div className="lm-card__body lm-col" style={{ gap: 4 }}>
            <div className="lm-card__title lm-ellipsis-1" style={{ fontSize: 15 }}>{part.title}</div>
            <div className="lm-meta lm-ellipsis-1">
              {part.authorName || "设计师"}
              {part.authorOfficial ? " · 已认证" : ""}
            </div>
            <div className="lm-meta lm-ellipsis-1">
              {kitText}
              {part.pieceCount && part.pieceCount > 0 ? ` · ${part.pieceCount} 分件` : ""}
              {part.effectPhotos.length > 0 ? ` · ${part.effectPhotos.length} 效果图` : ""}
            </div>
          </div>
        </Link>
        {onExperience && part.glbKey ? (
          <button
            type="button"
            className="lm-btn lm-btn--sm lm-btn--soft lm-modexp-btn"
            aria-label={`体验改件：${part.title}`}
            onClick={() => onExperience(part.id)}
          >
            体验
          </button>
        ) : null}
      </div>
    </div>
  );
}
