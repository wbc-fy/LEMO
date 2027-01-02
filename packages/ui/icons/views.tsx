/**
 * 图标分组 —— 视图与工具（2026-10 自 Icons.tsx 拆出）
 * 收纳：展柜三种布局切换（网格/画廊/横排）+ 拼装工作台四枚工具
 * （快速/自由/爆炸/全板件总览，末枚为 M5-A 新增）。
 * 归组依据：均为"视图形态切换"语义（改变呈现方式而非触发动作）。
 * 设计语言与外壳见 ./base.tsx；对外出口统一经门面 ../Icons.tsx。
 */
import { Svg, type IconProps } from "./base";

/* ---------- 展柜布局切换 ---------- */

/** 标准网格 */
export const IconGrid = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.8" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8" />
  </Svg>
);

/** 精选画廊（大图） */
export const IconGallery = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2.5" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15-4.5-4.5L6 21" />
  </Svg>
);

/** 紧凑陈列（横排） */
export const IconRows = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="4" rx="1.5" />
    <rect x="3" y="10" width="18" height="4" rx="1.5" />
    <rect x="3" y="16" width="18" height="4" rx="1.5" />
  </Svg>
);

/* ---------- 拼装模式与工具 ---------- */

/** 闪电（快速体验模式） */
export const IconBolt = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13 2 4.5 13.5H11L10 22l9-11.8h-6.6Z" />
  </Svg>
);

/** 扳手（自由拼装模式） */
export const IconWrench = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14.6 6.2a4.8 4.8 0 0 0-6.2 6.2L3.4 17.4a2.1 2.1 0 0 0 3 3l5-5a4.8 4.8 0 0 0 6.2-6.2l-2.9 2.9-2.9-.6-.6-2.9Z" />
  </Svg>
);

/** 爆炸星芒（爆炸视图） */
export const IconBurst = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v18" />
    <path d="M3 12h18" />
    <path d="m5.6 5.6 12.8 12.8" />
    <path d="M18.4 5.6 5.6 18.4" />
  </Svg>
);

/** 零件盘（全板件总览）：分格托盘 = 盒内全部零件平铺陈列（M5-A） */
export const IconTray = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="5.5" width="18" height="13" rx="2" />
    <path d="M9 5.5v13" />
    <path d="M15 5.5v13" />
    <path d="M3 12h18" />
  </Svg>
);
