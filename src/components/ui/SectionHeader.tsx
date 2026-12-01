/**
 * 分区标题行（如"精选收藏集"、"新品推广"）
 * 左标题 + 右侧可选"更多"链接或操作
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { IconChevronRight } from "@/components/ui/Icons";
import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  title: ReactNode;
  /** "更多"链接地址 */
  moreHref?: string;
  moreLabel?: string;
  /** 右侧自定义操作（优先于 moreHref） */
  extra?: ReactNode;
  className?: string;
}

export default function SectionHeader({
  title,
  moreHref,
  moreLabel = "更多",
  extra,
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn("lm-row--between", className)} style={{ marginBottom: 12 }}>
      <h2 className="lm-section-title">{title}</h2>
      {extra ??
        (moreHref ? (
          <Link
            href={moreHref}
            className="lm-meta"
            style={{ color: "var(--lemo-action-background)", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 2 }}
          >
            {moreLabel} <IconChevronRight size={14} strokeWidth={2} />
          </Link>
        ) : null)}
    </div>
  );
}
