"use client";

/**
 * 按钮组件（规范 §04.1）
 * - 主按钮：主蓝底白字，高度 44–48px，圆角 14–16px
 * - 一个视图只突出一个主要动作（由页面层遵守）
 * - 支持 默认/按下/禁用/加载中 四种状态
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "soft" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** 小尺寸（列表内次要操作） */
  size?: "sm" | "md";
  /** 占满一行 */
  block?: boolean;
  /** 加载中：显示转圈并自动禁用 */
  loading?: boolean;
  /** 前置图标（emoji 或文本符号） */
  icon?: ReactNode;
  children?: ReactNode;
}

export default function Button({
  variant = "primary",
  size = "md",
  block = false,
  loading = false,
  icon,
  className,
  disabled,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={cn(
        "lm-btn",
        `lm-btn--${variant}`,
        size === "sm" && "lm-btn--sm",
        block && "lm-btn--block",
        className
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="lm-btn__spinner" aria-hidden /> : icon}
      {children}
    </button>
  );
}
