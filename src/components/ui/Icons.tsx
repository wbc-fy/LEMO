"use client";

/**
 * ============================================================
 *  LEMO 图标库 —— 内联 SVG 线性图标
 *  统一设计语言：24 视口 / 1.8px 圆头描边 / currentColor 继承文字色
 *  相比 emoji：跨平台渲染一致、线条柔和、选中态可随主题变色
 *  内容型图标（藏品封面 emoji、成就徽章等）不属于本文件范畴
 * ============================================================
 * 2026-10 模块化拆分：本文件为纯 re-export 门面，40 枚图标按语义分五组
 *   存放于 ./icons/ 目录（base 外壳 + nav 导航菜单 / actions 通用操作 /
 *   social 互动官方 / views 视图工具 / states 状态标记）。
 * 门面职责：保 "@/components/ui/Icons" 旧路径与全量具名导出不变（33 消费方
 *   零改动）；新增图标请放入对应分组文件并在此补一行 re-export。
 * 分组边界：一组只 import ./base，组间禁止互引（防循环，同 lib/api 四规则）。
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

/* ---------- 顶栏与通用操作（11） ---------- */
export {
  IconBell,
  IconSearch,
  IconPlus,
  IconClose,
  IconCheck,
  IconInfo,
  IconChevronLeft,
  IconChevronRight,
  IconTrash,
  IconArrowUp,
  IconArrowDown,
} from "./icons/actions";

/* ---------- 互动与官方（9） ---------- */
export {
  IconHeart,
  IconComment,
  IconShare,
  IconFlag,
  IconStar,
  IconFlame,
  IconMegaphone,
  IconInbox,
  IconMail,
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
