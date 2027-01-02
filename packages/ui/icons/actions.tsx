/**
 * 图标分组 —— 顶栏与通用操作（2026-10 自 Icons.tsx 拆出）
 * 收纳：通知/搜索/增删改/方向箭头等跨页面通用操作图标（11 枚，全库最大组）。
 * 归组依据：均为"动作触发"语义，与导航入口、互动反馈区分。
 * 设计语言与外壳见 ./base.tsx；对外出口统一经门面 ../Icons.tsx。
 */
import { Svg, type IconProps } from "./base";

/* ---------- 顶栏与通用操作 ---------- */

/** 频道切换 */
export const IconSwap = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 8h18l-4-4M21 16H3l4 4" />
  </Svg>
);

/** 通知铃铛 */
export const IconBell = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9" />
    <path d="M13.7 20a2 2 0 0 1-3.4 0" />
  </Svg>
);

/** 更多菜单（竖三点，B站详情页⋮同款语义） */
export const IconMore = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="5" r="1.7" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
    <circle cx="12" cy="19" r="1.7" fill="currentColor" stroke="none" />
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

/** 写评论（小红书底栏「说点什么」的笔形） */
export const IconEdit = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3" />
    <path d="m13.5 6.5 4 4" />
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

/* ---------- 2026-10-24 自绘图标补全：系统 emoji 退场（播放控制 / 等待 / 成功 / 拼图） ---------- */

/** 播放（替代 ▶ 文本符号，工作台放映条） */
export const IconPlay = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 5.6 19 12 8 18.4Z" />
  </Svg>
);

/** 暂停（替代 ⏸） */
export const IconPause = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.4 5.4v13.2M14.6 5.4v13.2" />
  </Svg>
);

/** 回到上一步（替代 ⏮） */
export const IconStepBack = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18.6 5.6 8.4 12l10.2 6.4Z" />
    <path d="M5.4 5v14" />
  </Svg>
);

/** 前往下一步（替代 ⏭） */
export const IconStepForward = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5.4 5.6 15.6 12 5.4 18.4Z" />
    <path d="M18.6 5v14" />
  </Svg>
);

/** 快进 / 跳过至结尾（替代 ⏩） */
export const IconFastForward = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 6.6 11 12l-7.6 5.4Z" />
    <path d="M12.6 6.6 20.2 12l-7.6 5.4Z" />
  </Svg>
);

/** 沙漏（等待态，替代 ⏳） */
export const IconHourglass = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.4 3.4h11M6.4 20.6h11" />
    <path d="M7.6 3.4v3.2c0 1.6 4.4 3.2 4.4 5.4s-4.4 3.8-4.4 5.4v3.2M16.4 3.4v3.2c0 1.6-4.4 3.2-4.4 5.4s4.4 3.8 4.4 5.4v3.2" />
  </Svg>
);

/** 成功（圆内勾，替代 ✅；线框版比裸 ✓ 更像一个状态标记） */
export const IconCheckCircle = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.8" />
    <path d="m7.8 12.4 2.8 2.8 5.6-6" />
  </Svg>
);

/** 拼图块（按部位拼装的语义，替代 🧩） */
export const IconPuzzle = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.4 8.6h3.2a2.2 2.2 0 1 1 4.2 0h3.6v3.2a2.2 2.2 0 1 1 0 4.2v3.4H4.4Z" />
    <path d="M15.4 8.6h4.2v4.2" />
  </Svg>
);

/* ---------- 2026-12-03 小红书详情/评论排版补齐：评论输入工具与分享箭头 ---------- */

/** 语音评论（麦克风；前端入口先行，录音能力待后端） */
export const IconMic = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="2.6" width="6" height="10.4" rx="3" />
    <path d="M5.4 10.8a6.6 6.6 0 0 0 13.2 0" />
    <path d="M12 17.4v3.4" />
  </Svg>
);

/** 图片评论 / 发图（相框 + 山形） */
export const IconImage = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4.6" width="18" height="14.8" rx="2.4" />
    <circle cx="8.4" cy="9.8" r="1.5" />
    <path d="m21 15.6-4.8-4.8L5.2 21" />
  </Svg>
);

/** @ 提及（评论输入） */
export const IconAt = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4.1 8" />
  </Svg>
);

/** 翻译（「文 A」双字结构，评论区「翻译」按钮） */
export const IconTranslate = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 5.2h7.8" />
    <path d="M7.3 3.4v1.8" />
    <path d="M9.6 5.2c-.5 3.6-2.4 6-5.6 7.6" />
    <path d="M5.2 8.4c1 2.2 2.7 3.7 5 4.6" />
    <path d="m13.2 20 3.9-10.4L21 20" />
    <path d="M14.7 16.6h4.8" />
  </Svg>
);

/** 评论排序（短横线阶梯；小红书评论标题右侧的排序入口） */
export const IconSort = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6.6h16" />
    <path d="M4 12h10.5" />
    <path d="M4 17.4h6" />
  </Svg>
);

/** 分享（直立箭头 + 托盘；横平竖直，22px 下不糊） */
export const IconForward = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 15.4V3.4" />
    <path d="m8.2 7.2 3.8-3.8 3.8 3.8" />
    <path d="M5 13v6.4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V13" />
  </Svg>
);

/** 纸飞机（私信好友 / 分享给好友） */
export const IconSend = (p: IconProps) => (
  <Svg {...p}>
    <path d="M21.4 3.6 2.9 10.4l6.2 2.3 2.3 6.2Z" />
    <path d="m9.1 12.7 5.7-5.7" />
  </Svg>
);
