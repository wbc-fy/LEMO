/**
 * 图标分组 —— 顶栏与通用操作（2026-10 自 Icons.tsx 拆出）
 * 收纳：通知/搜索/增删改/方向箭头等跨页面通用操作图标（11 枚，全库最大组）。
 * 归组依据：均为"动作触发"语义，与导航入口、互动反馈区分。
 * 设计语言与外壳见 ./base.tsx；对外出口统一经门面 ../Icons.tsx。
 */
import { Svg, type IconProps } from "./base";

/* ---------- 顶栏与通用操作 ---------- */

/** 通知铃铛 */
export const IconBell = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9" />
    <path d="M13.7 20a2 2 0 0 1-3.4 0" />
  </Svg>
);

/** 搜索放大镜 */
export const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m21 21-4.3-4.3" />
  </Svg>
);

/** 加号（FAB / 添加模块） */
export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </Svg>
);

/** 清空 ✕ */
export const IconClose = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </Svg>
);

/** 成功对勾（Toast 成功态） */
export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="m4.5 12.5 5 5 10-11" />
  </Svg>
);

/** 信息提示（Toast 信息态） */
export const IconInfo = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <path d="M12 7.6v.8" />
  </Svg>
);

/** 返回（向左箭头） */
export const IconChevronLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="m15 18-6-6 6-6" />
  </Svg>
);

/** 更多（向右箭头） */
export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9 18 6-6-6-6" />
  </Svg>
);

/** 删除（垃圾桶） */
export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 6h18" />
    <path d="M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6" />
    <path d="M19 6v13.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
  </Svg>
);

/** 上移 */
export const IconArrowUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 19V5" />
    <path d="m5 12 7-7 7 7" />
  </Svg>
);

/** 下移 */
export const IconArrowDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14" />
    <path d="m19 12-7 7-7-7" />
  </Svg>
);
