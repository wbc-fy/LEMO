"use client";

/**
 * 标签筛选 Chips（规范 §04.1：28–34px 胶囊型，可横向滚动）
 * 选中态：浅蓝背景 + 深蓝字 + 加粗（不只靠颜色区分）
 */
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export interface ChipItem {
  key: string;
  label: string;
}

interface ChipRowProps {
  items: ChipItem[];
  activeKey: string;
  onChange: (key: string) => void;
  /** 无障碍分组名（读屏器） */
  ariaLabel?: string;
  className?: string;
  /** 外层容器行内样式（如间距微调） */
  style?: CSSProperties;
}

export default function ChipRow({ items, activeKey, onChange, ariaLabel, className, style }: ChipRowProps) {
  if (!items?.length) return null;
  return (
    <div className={cn("lm-chip-row", className)} style={style} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            className={cn("lm-chip", active && "lm-chip--active")}
            onClick={() => onChange(item.key)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
