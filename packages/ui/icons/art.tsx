/**
 * 图标分组 —— 内容图形（藏品 / 头像 / 机构的占位美术）
 * 为什么单独一组：封面与头像的"渐变 + 中心图形"是本项目的弱网不破图契约
 *   （skill 禁止事项 7：中心图形必须是纯前端矢量，零网络请求）。2026-10-24 起
 *   这一层从系统 emoji 字体换成自绘线描图形，语义与数据键不变，只是渲染方式换了。
 * 消费方不直接 import 本文件：`Cover` 经 ../coverArt.tsx 的 COVER_ART 映射取用
 *   （映射表按 emoji 字符串键查组件，见该文件头注的数据兼容教义）。
 * 设计语言见 ./base.tsx（24 视口 / 1.8 圆头描边 / currentColor）。
 * 归组依据：只放"描述内容是什么"的图形，不放"能做什么操作"（那在 actions.tsx）。
 */
import { Svg, type IconProps } from "./base";

/** 机体（🤖）：方头 + 天线 + 双眼 + 耳轴 */
export const IconBot = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="7.5" width="14" height="11" rx="3" />
    <path d="M12 7.5V4.6" />
    <circle cx="12" cy="3.4" r="1.1" />
    <path d="M9.4 12.2v1.6M14.6 12.2v1.6" />
    <path d="M10 16.6h4" />
    <path d="M3 11.5v3M21 11.5v3" />
  </Svg>
);

/** 机械臂（🦾）：底座 + 两段臂 + 夹爪 */
export const IconMechArm = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 20.5h7" />
    <circle cx="8" cy="17.6" r="2.2" />
    <path d="m9.6 16.2 4.2-4.2" />
    <circle cx="14.6" cy="10.8" r="2" />
    <path d="m16.1 9.3 3-3" />
    <path d="M19.1 6.3 21.6 6M19.1 6.3 19.8 3.8" />
  </Svg>
);

/** 猫（🐱）：头 + 双耳 + 须 */
export const IconCat = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.2 9.5 5.4 5.2l3.7 2.4M17.8 9.5l.8-4.3-3.7 2.4" />
    <path d="M12 6.8c3.9 0 6.4 2.8 6.4 6.4 0 4.1-2.9 6.6-6.4 6.6s-6.4-2.5-6.4-6.6C5.6 9.6 8.1 6.8 12 6.8Z" />
    <path d="M9.6 12.6h.01M14.4 12.6h.01" />
    <path d="M12 15v1.2M10 16.6l2 1 2-1" />
    <path d="M3.4 13.4h3M17.6 13.4h3" />
  </Svg>
);

/** 飞鸟 / 鹰（🦅）：身 + 翅 + 尾 */
export const IconBird = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 13.6c3.4 0 6-1.6 8.2-4.2 1.6-1.9 3.2-3 5-3.2M19 8.6l1.8-1.4" />
    <path d="M4.6 13c1 3.6 3.8 6 7.4 6 3 0 5.4-1.4 6.8-3.6" />
    <path d="M12.6 19.4 10 22M14.6 19l2.4 2.4" />
    <path d="M3 12.4l1.6 1.2" />
  </Svg>
);

/** 飞轮 / 轮组（🛞）：外圈 + 轮毂 + 胎纹 */
export const IconWheel = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.6" />
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 3.4v2.6M12 18v2.6M3.4 12H6M18 12h2.6" />
  </Svg>
);

/** 齿组（⚙️）：八齿直读，中心留孔 */
export const IconGear = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.5 2h3l.5 2.3 2 .83 1.98-1.27 2.16 2.16L18.87 8l.83 2 2.3.5v3l-2.3.5-.83 2 1.27 1.98-2.16 2.16L16 18.87l-2 .83-.5 2.3h-3l-.5-2.3-2-.83-1.98 1.27-2.16-2.16L5.13 16l-.83-2-2.3-.5v-3l2.3-.5.83-2-1.27-1.98 2.16-2.16L8 5.13l2-.83Z" />
    <circle cx="12" cy="12" r="3.25" />
  </Svg>
);

/** 工具组合（🛠️）：扳手 + 螺丝刀交叉 */
export const IconTools = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14.4 3.6a4 4 0 0 0-1.6 6.2l-8 8 2.4 2.4 8-8A4 4 0 0 0 21.4 10l-2.6 2.6-2.4-.6-.6-2.4Z" />
    <path d="m6.6 4.2 2.6 2.6" />
    <path d="M4.2 6.8 7 4" />
  </Svg>
);

/** 王冠（👑）：三尖 + 底带 */
export const IconCrown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 17.4 3 6.6l4.8 3.6L12 4.4l4.2 5.8L21 6.6l-1 10.8Z" />
    <path d="M4 20.2h16" />
  </Svg>
);

/** 涂装调色板（🎨）：瓢形 + 指孔 + 四色点 */
export const IconPalette = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.2c-4.9 0-8.8 3.6-8.8 8.2 0 3.4 2.4 5.4 5 5.4 1.5 0 2.2-.8 2.2-1.8 0-1.6 1.2-2.2 2.6-2.2h2.6c2.4 0 4.2-1.6 4.2-4 0-3.6-4-5.6-7.8-5.6Z" />
    <path d="M7.6 9.2h.01M11 7.4h.01M14.8 8.2h.01M7 12.8h.01" />
    <path d="M9.4 17.4c-.6 1.6.4 3.2 2.2 3.4" />
  </Svg>
);

/** 单剑（🗡️）：刃 + 护手 + 柄 */
export const IconSword = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20.4 3.6 11 13l-1.4 4 4-1.4 9.4-9.4c.6-2-1-4.6-2.6-2.6Z" />
    <path d="m9.6 13 1.4 1.4" />
    <path d="M7.4 15.6 4 19M5.4 13.6l5 5" />
  </Svg>
);

/** 双剑交叉（⚔️） */
export const IconSwords = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20.6 3.4 12 12M3.4 3.4 12 12" />
    <path d="m10.4 13.6 1.6.6.6 1.6M13.6 13.6l-1.6.6-.6 1.6" />
    <path d="m6.6 17.4 3 3M17.4 17.4l-3 3" />
    <path d="M4.6 15.8 8 19.2M19.4 15.8 16 19.2" />
  </Svg>
);

/** 沙丘荒漠（🏜️）：两道丘脊 + 日 */
export const IconDunes = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="17.6" cy="6.6" r="2.4" />
    <path d="M2.6 18.4c2-3.6 4.2-5.4 6.4-5.4s3.4 1.8 5.4 1.8 3.4-1.2 5-3" />
    <path d="M2.6 21h18.8" />
  </Svg>
);

/** 叶片 / 草（🍃 🌿 共用）：叶形 + 主脉 */
export const IconLeaf = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19.6 4.4C11.4 4 5.2 8 5.2 14.6c0 2.4 1.2 4.2 1.2 4.2s2.6-5.4 8.4-8c3.4-1.5 5.4-4 4.8-6.4Z" />
    <path d="M6.4 18.8c3-3.4 6.6-5.8 11-7.4" />
  </Svg>
);

/** 花（🌸）：五瓣 + 心 */
export const IconFlower = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="7" r="2.6" />
    <circle cx="7" cy="10.6" r="2.6" />
    <circle cx="17" cy="10.6" r="2.6" />
    <circle cx="9" cy="15.4" r="2.6" />
    <circle cx="15" cy="15.4" r="2.6" />
    <circle cx="12" cy="12.2" r="1.8" />
  </Svg>
);

/** 飞行物（🛸）：舱 + 体 + 光束 */
export const IconUfo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.4 10.6c0-2.8 1.6-4.6 3.6-4.6s3.6 1.8 3.6 4.6" />
    <ellipse cx="12" cy="12.4" rx="9" ry="3.4" />
    <path d="M6.6 18.4 8.8 21M17.4 18.4 15.2 21" />
  </Svg>
);

/** 载具（🏎️）：车身侧视 + 两轮 + 速度线 */
export const IconCar = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 14.6 5 10.4h9.6l3.4 2.6h2.6c.8 0 1.4.6 1.4 1.4v.2H3.4Z" />
    <circle cx="7.4" cy="16.6" r="1.8" />
    <circle cx="17" cy="16.6" r="1.8" />
    <path d="M2.6 8.6h5M4 5.6h3.4" />
  </Svg>
);

/** 包装箱（📦）：立方 + 封箱线 */
export const IconPackage = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.4 20.6 7v10L12 20.6 3.4 17V7Z" />
    <path d="M3.4 7 12 10.6 20.6 7M12 10.6v10" />
    <path d="m7.4 5.2 8.6 4.4" />
  </Svg>
);

/** 三叉戟（🔱）：三齿 + 杆 */
export const IconTrident = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 8.6v12M5.6 5.6v4.8c0 2 2.8 3.6 6.4 3.6s6.4-1.6 6.4-3.6V5.6" />
    <path d="M5.6 5.6 4 8M18.4 5.6 20 8M12 4.4v6" />
    <path d="M9.4 20.6h5.2" />
  </Svg>
);

/** 气球（🎈）：球体 + 系绳 */
export const IconBalloon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.4c3.2 0 5.6 2.6 5.6 6 0 4.2-3.4 7.4-5.6 7.4s-5.6-3.2-5.6-7.4c0-3.4 2.4-6 5.6-6Z" />
    <path d="M12 16.8v1.4M10.6 20.6c1.4-1 2.6-1 3.8 0" />
  </Svg>
);

/** 火箭（🚀）：体 + 舷窗 + 双尾翼 + 焰 */
export const IconRocket = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2.8c2.8 2.6 4 6 4 9.4 0 2.4-.8 4.4-1.6 5.6H9.6C8.8 16.6 8 14.6 8 12.2c0-3.4 1.2-6.8 4-9.4Z" />
    <circle cx="12" cy="10.4" r="1.8" />
    <path d="M8 13.4 5 16.6l3 .8M16 13.4l3 3.2-3 .8" />
    <path d="M10.6 20.2c.8.8 2 .8 2.8 0" />
  </Svg>
);

/** 场景 / 风光（🏞️）：画框 + 山 + 日 */
export const IconLandscape = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.4" y="4.6" width="17.2" height="14.8" rx="2" />
    <path d="m6.4 16.6 3.4-4.6 2.8 3.2 2.2-2.6 3 4" />
    <circle cx="16.4" cy="8.6" r="1.6" />
  </Svg>
);

/** 说明书 / 图鉴（📘📕📗📙 共用形，颜色由渐变区分） */
export const IconBook = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5.4 4.4h11a2.6 2.6 0 0 1 2.6 2.6v12.6H8a2.6 2.6 0 0 1-2.6-2.6Z" />
    <path d="M5.4 4.4A2 2 0 0 0 3.4 6.4v11.2a2 2 0 0 1 2-2" />
    <path d="M8.6 8.6h6.8M8.6 11.6h5" />
  </Svg>
);

/** 亮星（🌟）：五角 + 短芒 */
export const IconStarGlow = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 4 2.3 4.8 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2-3.8-3.7 5.2-.7Z" />
    <path d="M20 2.6v2.8M4 2.6v2.8M21.4 20h-2.8M5.4 20H2.6" />
  </Svg>
);

/** 流星（🌠）：星 + 拖尾弧 */
export const IconShootingStar = (p: IconProps) => (
  <Svg {...p}>
    <path d="m16.4 4.6 1.2 2.6 2.8.4-2 2 .5 2.8-2.5-1.3-2.5 1.3.5-2.8-2-2 2.8-.4Z" />
    <path d="M10.6 13.4 4 20M13.4 16.2l-2.2 2.2M8 11l-2.2 2.2" />
  </Svg>
);

/** 舰船（🛥️）：船体 + 舱 + 浪 */
export const IconShip = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 14.6h16l-2.2 4.2H6.2Z" />
    <path d="M7.4 14.6V9.4h9.2l1.6 5.2" />
    <path d="M11 9.4V6h2.6" />
    <path d="M2.6 21c1.4-1.2 2.8-1.2 4.2 0s2.8 1.2 4.2 0 2.8-1.2 4.2 0 2.2 1 3 .6" />
  </Svg>
);

/** 彗星（☄️）：核 + 三道尾迹 */
export const IconComet = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="16.4" cy="7.6" r="3.6" />
    <path d="M12.6 10.4 3.4 19.6M13.6 13.6l-5.4 5.4M10.4 8.4l-5.4.6" />
  </Svg>
);

/** 雪板 / 滑行（🎿）：双板 + 杖 */
export const IconSki = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7.4 3.4v14c0 1.8-1.6 3.2-3.6 3.2M16.6 3.4v14c0 1.8 1.6 3.2 3.6 3.2" />
    <path d="M4.6 20.6h4.4M15 20.6h4.4" />
    <path d="M11.2 6.6 12 20M13.4 6.6 12.6 20" />
  </Svg>
);

/** 卫星（🛰️）：本体 + 双帆 + 天碟 */
export const IconSatellite = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9.4" y="9.4" width="5.2" height="5.2" rx="1" />
    <path d="M9.4 12H4.6l2-2.6M14.6 12h4.8l-2 2.6" />
    <path d="M12 9.4V6.6M9.6 4.4a3.4 3.4 0 0 0 4.8 0" />
    <path d="M12 14.6v2.6l-1.6 2M12 17.2l1.6 2" />
  </Svg>
);

/** 店铺（🏪）：雨棚 + 门 */
export const IconShop = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 8.6 5.2 4.4h13.6l1.8 4.2" />
    <path d="M3.4 8.6h17.2v2.2H3.4Z" />
    <path d="M5.2 10.8V20h13.6v-9.2" />
    <path d="M9.6 20v-5.4h4.8V20" />
  </Svg>
);

/** 马戏帐篷（🎪）：顶 + 旗 + 门 */
export const IconTent = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.4 3.4 18.4h17.2Z" />
    <path d="M12 3.4V1.6l2.6 1.2-2.6 1.2" />
    <path d="M9.6 18.4c0-2.4 1-4 2.4-4s2.4 1.6 2.4 4" />
    <path d="M7 12.6h10" />
  </Svg>
);

/** 望远镜（🔭）：镜筒 + 三脚 */
export const IconTelescope = (p: IconProps) => (
  <Svg {...p}>
    <path d="m4.6 12.6 11.8-5.4 2.6 5-11.8 5.4Z" />
    <path d="m19 10 2-1M12.4 15.4 14 20.6M12.4 15.4 9.6 20.6M12.4 15.4h.2" />
    <path d="M13.4 13.6 8.6 18" />
  </Svg>
);

/** 相机（📸）：机身 + 镜 + 闪光灯 */
export const IconCamera = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 8.6h3.4l1.6-2.2h7.2l1.6 2.2h3.4v11H3.4Z" />
    <circle cx="12" cy="13.6" r="3.6" />
    <path d="M18.4 11.4h.01" />
  </Svg>
);

/** 厂房（🏭）：锯齿顶 + 烟囱 + 烟 */
export const IconFactory = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.4 20.4v-9l4.6 3v-3l4.6 3v-3h4.8v9Z" />
    <path d="M17.4 11.4V4.4h3v16" />
    <path d="M20.4 2.4c1 1 1 2 0 3M22 2.4c1 1 1 2 0 3" />
    <path d="M7 17.4h1.6M11.6 17.4h1.6" />
  </Svg>
);
