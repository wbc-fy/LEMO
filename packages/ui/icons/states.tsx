/**
 * 图标分组 —— 状态与标记（2026-10 自 Icons.tsx 拆出）
 * 收纳：未公开锁 / 404 指南针 / 错误警示三角 / 精选四角星芒。
 * 归组依据：均为"内容状态或修饰标记"语义（不触发交互，只表达含义）。
 * 设计语言与外壳见 ./base.tsx；对外出口统一经门面 ../Icons.tsx。
 */
import { Svg, type IconProps } from "./base";

/* ---------- 其他状态 ---------- */

/** 挂锁（未公开内容） */
export const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
    <path d="M12 14.5v2" />
  </Svg>
);

/** 指南针（404 迷路） */
export const IconCompass = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5Z" />
  </Svg>
);

/** 警示三角（错误状态） */
export const IconWarn = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.3 3.9 2.6 17.4A2 2 0 0 0 4.3 20.4h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9.5v4.2" />
    <path d="M12 17v.6" />
  </Svg>
);

/** 四角星芒（精选/亮点 ✦） */
export const IconSpark = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z" />
  </Svg>
);

/** 禁止符（批次12：拉黑——BlockButton / me 菜单「黑名单」/me/blocks） */
export const IconBan = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.6 5.6 12.8 12.8" />
  </Svg>
);
