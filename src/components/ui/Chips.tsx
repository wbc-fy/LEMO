"use client";

/**
 * 标签筛选 Chips（规范 §04.1：28–34px 胶囊型，可横向滚动）
 * 选中态：黑底白字 + 加粗（不只靠颜色区分）
 * 边缘渐隐只在真溢出时挂（量 scrollWidth/scrollLeft + ResizeObserver）：
 * 放得下的行不渐隐，否则末个 chip 选中色块被吃掉一角（11-16 热帖实证）。
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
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
  const ref = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const next = { left: el.scrollLeft > 1, right: max > 1 && el.scrollLeft < max - 1 };
      setFade((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [items, activeKey]);

  if (!items?.length) return null;
  return (
    <div
      ref={ref}
      className={cn(
        "lm-chip-row",
        fade.left && "lm-chip-row--fade-left",
        fade.right && "lm-chip-row--fade-right",
        className
      )}
      style={style}
      role="tablist"
      aria-label={ariaLabel}
    >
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