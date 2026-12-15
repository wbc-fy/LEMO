"use client";

/**
 * 页面状态组件（规范 §04.2 页面五种状态）
 * - EmptyState：图标 + 一句话价值说明 + 一个主要按钮
 * - ErrorBox  ：说明发生什么、是否保存了操作、如何重试（含 onRetry 交互）
 * - Skeleton  ：加载骨架屏（图片卡片用）
 * 含事件处理器（重试按钮），声明为客户端组件以兼容服务端渲染场景。
 */
import type { ReactNode } from "react";
import { IconInbox, IconWarn } from "@/components/ui/Icons";
import { cn } from "@/lib/utils";

/* ---------- 空状态 ---------- */
interface EmptyStateProps {
  /** 线性图标组件（推荐）；也兼容旧字符串 */
  icon?: ReactNode;
  /** 一句话价值说明，如"添加第一件藏品" */
  text: ReactNode;
  /** 主要操作按钮（最多一个） */
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon = <IconInbox size={40} strokeWidth={1.5} />, text, action, className }: EmptyStateProps) {
  return (
    <div className={cn("lm-empty", className)}>
      <div className="lm-empty__icon" aria-hidden>
        {icon}
      </div>
      <div role="status" className="lm-empty__text">{text}</div>
      {action}
    </div>
  );
}

/* ---------- 错误状态 ---------- */
interface ErrorBoxProps {
  title?: string;
  /** 说明发生什么 + 是否保存了操作 */
  desc?: ReactNode;
  /** 重试回调（提供时展示重试按钮） */
  onRetry?: () => void;
  className?: string;
}

export function ErrorBox({
  title = "加载出现问题",
  desc = "内容未能加载，之前的操作已保留。",
  onRetry,
  className,
}: ErrorBoxProps) {
  return (
    <div className={cn("lm-error-box", className)}>
      <div className="lm-error-box__icon" aria-hidden>
        <IconWarn size={32} strokeWidth={1.6} />
      </div>
      <div role="alert" className="lm-error-box__title">{title}</div>
      <div className="lm-error-box__desc">{desc}</div>
      {onRetry && (
        <button type="button" className="lm-btn lm-btn--primary" onClick={onRetry}>
          重新加载
        </button>
      )}
    </div>
  );
}

/* ---------- 骨架屏 ---------- */

/** 单行文本骨架 */
export function SkeletonText({ width = "100%", height = 14 }: { width?: number | string; height?: number }) {
  return (
    <div
      className="lm-skel lm-skel--text"
      style={{ width: typeof width === "number" ? `${width}px` : width, height }}
      aria-hidden
    />
  );
}

/** 图文卡片骨架（广场/展柜列表加载态） */
export function SkeletonCard({ ratio = "4-5" }: { ratio?: "4-5" | "1-1" }) {
  return (
    <div className="lm-card">
      <div
        className="lm-skel"
        style={{ aspectRatio: ratio === "1-1" ? "1 / 1" : "4 / 5" }}
        aria-hidden
      />
      <div className="lm-card__body lm-col">
        <SkeletonText width="80%" />
        <SkeletonText width="45%" height={12} />
      </div>
    </div>
  );
}

/** 网格骨架：count 个卡片 */
export function SkeletonGrid({ count = 4, ratio = "4-5" }: { count?: number; ratio?: "4-5" | "1-1" }) {
  return (
    <div className={ratio === "1-1" ? "lm-grid-cabinet" : "lm-grid-2col"} aria-busy="true" aria-label="内容加载中">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} ratio={ratio} />
      ))}
    </div>
  );
}

/** 列表行骨架（论坛帖子列表加载态） */
export function SkeletonRows({ count = 5 }: { count?: number }) {
  return (
    <div className="lm-col" aria-busy="true" aria-label="内容加载中">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="lm-card lm-card--pad lm-row" style={{ gap: 12 }}>
          <div className="lm-skel lm-skel--circle" style={{ width: 40, height: 40, flex: "none" }} aria-hidden />
          <div className="lm-col" style={{ flex: 1, gap: 6 }}>
            <SkeletonText width="70%" />
            <SkeletonText width="40%" height={12} />
          </div>
        </div>
      ))}
    </div>
  );
}
