/**
 * 图标分组 —— 互动与官方（2026-10 自 Icons.tsx 拆出）
 * 收纳：点赞/评论/分享/举报/收藏/热门六枚互动图标 + 官方公告/收件盘两枚。
 * 归组依据：均为"社区关系"语义（人与人、人与内容、官方与人）。
 * IconHeart / IconStar 带 filled 可选参：激活态填充（收藏/喜欢已选）。
 * 设计语言与外壳见 ./base.tsx；对外出口统一经门面 ../Icons.tsx。
 */
import { Svg, type IconProps } from "./base";

/* ---------- 互动 ---------- */

/** 点赞爱心 */
export const IconHeart = (p: IconProps & { filled?: boolean }) => (
  <Svg {...p}>
    <path
      d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 1 0-7.1 7.1l1.7 1.7L12 21.5l7.1-7.1 1.7-1.7a5 5 0 0 0 0-7.1Z"
      fill={p.filled ? "currentColor" : "none"}
    />
  </Svg>
);

/** 表情（评论表情回应 / 输入框表情面板） */
export const IconSmile = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" />
    <path d="M9 9.6v.8" />
    <path d="M15 9.6v.8" />
  </Svg>
);

/** 评论气泡 */
export const IconComment = (p: IconProps) => (
  <Svg {...p}>
    <path d="M21 11.5a8.5 8.5 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.2a8.5 8.5 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5h.5A8.5 8.5 0 0 1 21 12Z" />
  </Svg>
);

/** 分享（链条） */
export const IconShare = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 13a5 5 0 0 0 7.5.6l3-3a5 5 0 0 0-7-7l-1.8 1.7" />
    <path d="M14 11a5 5 0 0 0-7.5-.6l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
  </Svg>
);

/** 举报小旗 */
export const IconFlag = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V4s-1 1-4 1-5-2-8-2-4 1-4 1Z" />
    <path d="M4 22v-7" />
  </Svg>
);

/** 心愿/收藏星星（filled 时填充，用于"我的收藏"激活态） */
export const IconStar = (p: IconProps & { filled?: boolean }) => (
  <Svg {...p}>
    <path
      d="m12 3.5 2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9Z"
      fill={p.filled ? "currentColor" : "none"}
    />
  </Svg>
);

/** 热门火焰（热门话题） */
export const IconFlame = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 22c4 0 6.5-2.6 6.5-6.2 0-2.8-1.6-4.8-3.2-6.4C13.8 7.9 13.3 5.6 13.8 3.5c-2.1.6-4.6 2.7-4.6 5.8 0 1-.5 1.6-1.1 1.6-.5 0-.9-.4-1-1.1C5.7 11.4 5.5 13 5.5 14.6 5.5 19.2 8 22 12 22Z" />
  </Svg>
);

/* ---------- 官方与消息 ---------- */

/** 扩音喇叭（官方公告） */
export const IconMegaphone = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 10.5v3a1.5 1.5 0 0 0 1.5 1.5H6l3.5 3.4c.7.6 1.5.2 1.5-.8V6c0-1-.8-1.4-1.5-.8L6 8.5H4.5A1.5 1.5 0 0 0 3 10Z" />
    <path d="M15 9.5a4 4 0 0 1 0 5" />
    <path d="M18 7a7.5 7.5 0 0 1 0 10" />
  </Svg>
);

/** 收件盘（空状态默认） */
export const IconInbox = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 13h5l1.5 2.5h5L16 13h5" />
    <path d="M5.4 5h13.2a2 2 0 0 1 1.9 1.4L22 13v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4l1.5-6.6A2 2 0 0 1 5.4 5Z" />
  </Svg>
);

/** 信封（批次12：私信入口——首页顶栏红点 Badge / me 菜单 /messages） */
export const IconMail = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
    <path d="m3.5 7.5 7.4 5.1a2 2 0 0 0 2.2 0l7.4-5.1" />
  </Svg>
);

/* ---------- 2026-10-24 自绘图标补全：成就与庆祝（替代 🥇 🎉） ---------- */

/** 奖杯（成就徽章，替代 🥇） */
export const IconTrophy = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7.4 4.4h9.2v5.2a4.6 4.6 0 0 1-9.2 0Z" />
    <path d="M7.4 6H4.6v1.6a3.2 3.2 0 0 0 2.9 3.2M16.6 6h2.8v1.6a3.2 3.2 0 0 1-2.9 3.2" />
    <path d="M12 14.2v2.8M8.6 20.6h6.8l-.8-3.6H9.4Z" />
  </Svg>
);

/** 礼花筒（完成/庆祝，替代 🎉） */
export const IconParty = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 20.6 8 10.4l5.6 5.6Z" />
    <path d="M14.6 4.4v2.4M18.4 8.2h2.4M16.6 5.8l1.7 1.7M16.6 10.6l1.7-1.7M11 3.4l.6 1.8M20 13.4l-1.8.6" />
  </Svg>
);
