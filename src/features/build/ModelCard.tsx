/**
 * 预拼装型号卡片（规范 §05.2 型号列表）
 * 展示要素：数据完整度提示（已验证/测试版）、预计快速体验时间
 * （有验证数据才显示）、零件/步骤规模、上次进度（有存档时）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { IntegrityBadge } from "@/components/ui/Badges";
import { IconPlay, IconStar } from "@/components/ui/Icons";
import type { BuildModelSummary, BuildSessionState } from "@/lib/types";

interface ModelCardProps {
  model: BuildModelSummary;
  /** 该型号的本地存档（用于"继续上次进度"） */
  session?: BuildSessionState | null;
}

export default function ModelCard({ model, session }: ModelCardProps) {
  if (!model) return null;
  const total = model.stepsCount || 0;
  const done = Math.min(session?.stepIndex ?? 0, total);
  const hasProgress = done > 0;
  const progressPct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <Link href={`/build/${model.id}`} className="lm-card" aria-label={`进入工作台：${model.name}`}>
      <div style={{ position: "relative" }}>
        <span className="lm-corner-badge">
          <IntegrityBadge integrity={model.integrity} />
        </span>
        {hasProgress ? (
          <span className="lm-corner-badge lm-corner-badge--right lm-badge lm-badge--warning">
            <IconPlay size={12} strokeWidth={2} /> 继续 {progressPct}%
          </span>
        ) : null}
        <Cover cover={model.cover} ratio="4-5" artSize={44} />
      </div>
      <div className="lm-card__body lm-col" style={{ gap: 4 }}>
        <div className="lm-card__title lm-ellipsis-1" style={{ fontSize: 15 }}>{model.name}</div>
        <div className="lm-meta lm-ellipsis-1">
          {model.series} · {model.category} · 难度{" "}
          {/* 五星难度：自绘线性星（实心=已定级，轮廓=未定级），黑灰不抢色 */}
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 1, verticalAlign: "-1.5px" }}
            aria-label={`难度 ${model.difficulty ?? 1} / 5`}
          >
            {Array.from({ length: 5 }, (_, i) => {
              const on = i < (model.difficulty ?? 1);
              return (
                <IconStar
                  key={i}
                  size={11}
                  strokeWidth={1.6}
                  filled={on}
                  style={{ color: on ? "var(--lemo-text)" : "var(--lemo-border)" }}
                />
              );
            })}
          </span>
        </div>
        <div className="lm-meta">
          {model.partsCount} 零件 · {model.stepsCount} 步骤
          {/* 预计时长：有验证数据才显示（规范 §05.2） */}
          {model.estQuickMinutes ? ` · 快速体验约 ${model.estQuickMinutes} 分钟` : ""}
        </div>
      </div>
    </Link>
  );
}
