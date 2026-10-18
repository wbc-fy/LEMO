/**
 * 图标库公共外壳（2026-10 自 Icons.tsx 拆出）
 * 为什么存在：五个分组文件共用同一套描边参数与 props 契约，沉底避免组间互引。
 * 职责：IconProps 契约（size/strokeWidth/className/style）+ Svg 外壳（24 视口、
 *   1.8px 圆头描边、currentColor 继承文字色、aria-hidden 装饰性语义）。
 * 不管什么：任何具体图标图形（见同目录五个分组文件）。
 * 本文件不直接对外：IconProps 经门面 Icons.tsx re-export（33 消费方路径不变）。
 */
import type { ReactNode } from "react";

export interface IconProps {
  /** 图标尺寸（px），默认 20 */
  size?: number;
  /** 描边粗细，默认 1.8 */
  strokeWidth?: number;
  className?: string;
  style?: React.CSSProperties;
}

/** SVG 公共外壳：所有图标共用同一套描边参数，保证视觉统一 */
export function Svg({ size = 20, strokeWidth = 1.8, className, style, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden
      focusable="false"
    >
      {children}
    </svg>
  );
}
