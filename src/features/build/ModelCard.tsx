/**
 * 预拼装型号卡片（规范 §05.2 型号列表）
 * 展示要素：数据完整度提示（已验证/测试版）、预计快速体验时间
 * （有验证数据才显示）、零件/步骤规模、上次进度（有存档时，卡片底部进度条）。
 * 收藏星标在右上角（按钮为 Link 的兄弟节点而非子节点——交互元素不可嵌套）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { IntegrityBadge } from "@/components/ui/Badges";
import { IconStar } from "@/components/ui/Icons";
import type { BuildModelSummary, BuildSessionState } from "@/lib/types";

interface ModelCardProps {
  model: BuildModelSummary;
  /** 该型号的本地存档（用于"继续上次进度"） */
  session?: BuildSessionState | null;
  /** 是否已收藏（星标亮起） */
  favorite?: boolean;
  /** 星标点击（不传则不渲染星标） */
  onToggleFavorite?: () => void;
}

export default function ModelCard({ model, session, favorite = false, onToggleFavorite }: ModelCardProps) {
  if (!model) return null;
  const total = model.stepsCount || 0;
  const done = Math.min(session?.stepIndex ?? 0, total);
  const hasProgress = done > 0;
  const progressPct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="lm-v31-model">
      <Link
        href={`/build/${model.id}`}
        prefetch={false}
        className="lm-card lm-v31-model__link"
        aria-label={`进入工作台：${model.name}`}
      >
        <div className="lm-v31-model__photo">
          <span className="lm-corner-badge lm-only-desktop">
            <IntegrityBadge integrity={model.integrity} />
          </span>
          <Cover cover={model.cover} ratio="4-5" artSize={44} />
        </div>
        <div className="lm-card__body lm-col lm-v31-model__body">
          <div className="lm-card__title lm-ellipsis-1" style={{ fontSize: 15 }}>{model.name}</div>
          {/* 排版行开关（build_models.layout CMS）：undefined=显示，显式 false 才隐藏 */}
          {model.layout?.showSeriesRow !== false ? (
            <div className="lm-meta lm-ellipsis-1 lm-only-desktop">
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
          ) : null}
          {model.layout?.showScaleRow !== false ? (
            <div className="lm-meta lm-only-desktop">
              {model.partsCount} 零件 · {model.stepsCount} 步骤
              {/* 预计时长：有验证数据才显示（规范 §05.2） */}
              {model.estQuickMinutes ? ` · 快速体验约 ${model.estQuickMinutes} 分钟` : ""}
            </div>
          ) : null}
          <div className="lm-meta lm-only-mobile lm-v31-model__meta">
            <IntegrityBadge integrity={model.integrity} />
            {model.layout?.showScaleRow !== false && total > 0 ? <span>{total} 步</span> : null}
          </div>
          {/* 上次进度：卡片底部进度条（与展柜卡片同款视觉），不再与「已验证」角标抢封面空间 */}
          {hasProgress ? (
            <div>
              <div
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="拼装进度"
                style={{ height: 6, borderRadius: 3, background: "var(--lemo-surface-soft)", overflow: "hidden" }}
              >
                <div style={{ width: `${progressPct}%`, height: "100%", borderRadius: 3, background: "var(--lemo-warning)" }} />
              </div>
              <span className="lm-meta">继续 {progressPct}%</span>
            </div>
          ) : null}
        </div>
      </Link>
      {/* 收藏星标：白色圆底承托，收藏后实心金星（不只靠颜色：aria-pressed + 实心形态双信号） */}
      {onToggleFavorite ? (
        <button
          type="button"
          className="lm-corner-badge lm-corner-badge--right lm-v31-model__favorite"
          aria-pressed={favorite}
          aria-label={favorite ? `取消收藏 ${model.name}` : `收藏 ${model.name}`}
          onClick={onToggleFavorite}
        >
          <IconStar
            size={15}
            filled={favorite}
            style={{ color: favorite ? "var(--lemo-star)" : "var(--lemo-text)", opacity: favorite ? 1 : 0.45 }}
          />
        </button>
      ) : null}
    </div>
  );
}
