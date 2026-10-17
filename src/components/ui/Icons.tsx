"use client";

/**
 * ============================================================
 *  LEMO 图标库 —— 内联 SVG 线性图标
 *  统一设计语言：24 视口 / 1.8px 圆头描边 / currentColor 继承文字色
 *  相比 emoji：跨平台渲染一致、线条柔和、选中态可随主题变色
 *  内容型图标（藏品封面 emoji、成就徽章等）不属于本文件范畴
 * ============================================================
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
function Svg({ size = 20, strokeWidth = 1.8, className, style, children }: IconProps & { children: ReactNode }) {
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

/* ---------- 底部导航四入口 ---------- */

/** 首页：圆顶小房子 */
export const IconHome = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 10.5 12 3.5l9 7" />
    <path d="M5.5 9.5V19a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.5" />
    <path d="M9.5 21v-5.5a2.5 2.5 0 0 1 5 0V21" />
  </Svg>
);

/** 预拼装：立体零件盒（双核心之一） */
export const IconBuild = (p: IconProps) => (
  <Svg {...p}>
    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
    <path d="m3.3 7 8.7 5 8.7-5" />
    <path d="M12 22V12" />
  </Svg>
);

/** 展柜：双层陈列架（双核心之二） */
export const IconCabinet = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2.5" />
    <path d="M3 9.5h18" />
    <path d="M3 15.5h18" />
    <path d="M7 6.2h4" />
    <path d="M14 12.2h4" />
  </Svg>
);

/** 我的：圆头像 + 肩部弧线 */
export const IconUser = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="3.8" />
    <path d="M5 20.5a7 7 0 0 1 14 0" />
  </Svg>
);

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

/* ---------- 个人中心菜单（极简线条系列） ---------- */

/** 双人（关注与粉丝） */
export const IconUsers = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3.4" />
    <path d="M3 19.5a6 6 0 0 1 12 0" />
    <path d="M16 5.2a3.4 3.4 0 0 1 0 6.4" />
    <path d="M17.5 14.3a6 6 0 0 1 3.5 5.2" />
  </Svg>
);

/** 帖子/文档（折角文件 + 文字行） */
export const IconFileText = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
    <path d="M14 3v5h5" />
    <path d="M9 13h6" />
    <path d="M9 17h4" />
  </Svg>
);

/** 草稿箱（收纳盒） */
export const IconArchive = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="4.5" rx="1.5" />
    <path d="M5 8.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5" />
    <path d="M10 12.5h4" />
  </Svg>
);

/** 滑杆调节（账号与隐私设置） */
export const IconSliders = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7.5h7.5" />
    <path d="M18.5 7.5H21" />
    <circle cx="15" cy="7.5" r="2.4" />
    <path d="M4 16.5h1.5" />
    <path d="M12.5 16.5H21" />
    <circle cx="9" cy="16.5" r="2.4" />
  </Svg>
);

/** 盾牌（内容安全） */
export const IconShield = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3 5 5.8v5c0 4.4 2.9 7.9 7 9.7 4.1-1.8 7-5.3 7-9.7v-5Z" />
    <path d="m9.2 11.8 2 2 3.6-3.8" />
  </Svg>
);

/** 帮助（圆圈问号） */
export const IconHelp = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.6 9.4a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2-2.5 3.3" />
    <path d="M12 16.9v.6" />
  </Svg>
);

/** 地球（我的公开主页） */
export const IconGlobe = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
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
