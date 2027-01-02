"use client";

/**
 * ============================================================
 *  LEMO 图标库 —— 内联 SVG 线性图标
 *  统一设计语言：24 视口 / 1.8px 圆头描边 / currentColor 继承文字色
 *  相比 emoji：跨平台渲染一致、线条柔和、选中态可随主题变色
 * ============================================================
 * 2026-10 模块化拆分；2026-10-24 起**全站不再使用系统 emoji 字体做图标**：
 *   原"内容型 emoji"（藏品封面、头像占位、成就徽章）也归入本库，落在 art 组
 *   （33 枚内容图形，纯矢量零网络请求，继续守住弱网不破图契约 §04.2）。
 *   emoji 字符串仍然留在数据里（CoverStyle.emoji = 语义键，生产行与本地副本都带着它），
 *   渲染层经 应用层的 coverArt.tsx 的 COVER_ART 把键查成图形 → **零 schema 迁移、旧行照样出图**。
 * 本文件为纯 re-export 门面，86 枚图标按语义分六组存放于 ./icons/ 目录
 *   （base 外壳 + nav 导航菜单 / actions 通用操作 / social 互动官方 /
 *   views 视图工具 / states 状态标记 / art 内容图形）。
 * 门面职责：保 "@/components/ui/Icons" 旧路径与全量具名导出不变（33 消费方
 *   零改动）；新增图标请放入对应分组文件并在此补一行 re-export。
 * 分组边界：一组只 import ./base，组间禁止互引（防循环，同 lib/api 四规则）。
 *   → 所以"emoji 键 → 图形组件"的映射表不放在本门面里，放 应用层的 coverArt.tsx（消费侧）。
 */

/* ---------- 公共契约（IconProps 为公开面，消费方经本门面取用） ---------- */
export type { IconProps } from "./icons/base";

/* ---------- 导航与菜单（11） ---------- */
export {
  IconHome,
  IconBuild,
  IconCabinet,
  IconUser,
  IconUsers,
  IconFileText,
  IconArchive,
  IconSliders,
  IconShield,
  IconHelp,
  IconGlobe,
} from "./icons/nav";

/* ---------- 顶栏与通用操作（20） ---------- */
export {
  IconBell,
  IconMore,
  IconSearch,
  IconPlus,
  IconEdit,
  IconClose,
  IconCheck,
  IconInfo,
  IconChevronLeft,
  IconChevronRight,
  IconTrash,
  IconArrowUp,
  IconArrowDown,
  IconSwap,
  IconPlay,
  IconPause,
  IconStepBack,
  IconStepForward,
  IconFastForward,
  IconHourglass,
  IconCheckCircle,
  IconPuzzle,
  IconMic,
  IconImage,
  IconAt,
  IconTranslate,
  IconSort,
  IconForward,
  IconSend,
} from "./icons/actions";

/* ---------- 互动与官方（11） ---------- */
export {
  IconHeart,
  IconComment,
  IconSmile,
  IconShare,
  IconFlag,
  IconStar,
  IconFlame,
  IconMegaphone,
  IconInbox,
  IconMail,
  IconTrophy,
  IconParty,
} from "./icons/social";

/* ---------- 视图与工具（7） ---------- */
export {
  IconGrid,
  IconGallery,
  IconRows,
  IconBolt,
  IconWrench,
  IconBurst,
  IconTray,
} from "./icons/views";

/* ---------- 状态与标记（5） ---------- */
export { IconLock, IconCompass, IconWarn, IconSpark, IconBan } from "./icons/states";

/* ---------- 内容图形：封面 / 头像 / 机构占位美术（33） ---------- */
export {
  IconBot,
  IconMechArm,
  IconCat,
  IconBird,
  IconWheel,
  IconGear,
  IconTools,
  IconCrown,
  IconPalette,
  IconSword,
  IconSwords,
  IconDunes,
  IconLeaf,
  IconFlower,
  IconUfo,
  IconCar,
  IconPackage,
  IconTrident,
  IconBalloon,
  IconRocket,
  IconLandscape,
  IconBook,
  IconStarGlow,
  IconShootingStar,
  IconShip,
  IconComet,
  IconSki,
  IconSatellite,
  IconShop,
  IconTent,
  IconTelescope,
  IconCamera,
  IconFactory,
} from "./icons/art";
