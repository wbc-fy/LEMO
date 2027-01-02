/**
 * 图标分组 —— 导航与菜单（2026-10 自 Icons.tsx 拆出）
 * 收纳：底部导航四入口（首页/预拼装/展柜/我）+ 个人中心菜单七项。
 * 归组依据：两者同为"入口跳转"语义，消费方集中在 navItems 配置与 me 页菜单表。
 * 设计语言与外壳见 ./base.tsx；对外出口统一经门面 ../Icons.tsx。
 */
import { Svg, type IconProps } from "./base";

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
