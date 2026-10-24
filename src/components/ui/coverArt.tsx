/**
 * 封面 / 头像占位的美术映射（emoji 语义键 → 自绘线描图形）
 *
 * 为什么存在这一层，而不是把 `CoverStyle.emoji` 改名或改类型：
 *   `cover` 在 PocketBase 里是 json 列，生产已有行、以及每个用户浏览器
 *   localStorage 的本机副本，存的都是 `{ gradient, emoji }`。改字段名 = 走 §四 11 站
 *   checklist + 迁移 + 副本回写风险，只为换个渲染方式完全不划算。
 *   → **emoji 字符串降级为"语义键"**：数据一个字不动，渲染层查表出图形。
 *     旧行、离线副本、演示种子全部照常出图，且从此不再依赖系统 emoji 字体。
 *
 * 键的写法：数据里同一个图形可能带或不带 U+FE0F（"🗡" 与 "🗡️"），查表前统一剥掉，
 *   所以本表的键一律写不带 VS16 的基础码位。
 *
 * 未知键（将来新增藏品用了没登记过的 emoji）→ 回落 IconSpark，不报错、不留空洞：
 *   占位美术宁可朴素，也不能出现破图（规范 §04.2 / skill 禁止事项 7）。
 */
import type { FC } from "react";
import type { CoverStyle } from "@/lib/types";
import {
  IconBalloon,
  IconBird,
  IconBot,
  IconCabinet,
  IconCamera,
  IconCar,
  IconCat,
  IconComet,
  IconCrown,
  IconDunes,
  IconFactory,
  IconFlame,
  IconFlower,
  IconGear,
  IconLandscape,
  IconLeaf,
  IconMechArm,
  IconPackage,
  IconPalette,
  IconRocket,
  IconSatellite,
  IconShip,
  IconShop,
  IconShootingStar,
  IconSki,
  IconSpark,
  IconStar,
  IconStarGlow,
  IconSword,
  IconSwords,
  IconTelescope,
  IconTent,
  IconTools,
  IconTrident,
  IconUfo,
  IconWheel,
  IconWrench,
  IconBook,
  IconComment,
  IconHeart,
  IconMegaphone,
  IconSearch,
  IconUser,
  type IconProps,
} from "./Icons";

/** U+FE0F（emoji 变体选择符）：数据里同一图形带与不带两种写法，查表前一律剥掉 */
const VS16 = /️/g;

/** 藏品 / 头像 / 机构占位图形语汇（43 个键 → 33 枚图形，近义合并） */
const COVER_ART_MAP: Record<string, FC<IconProps>> = {
  "🤖": IconBot,
  "🦾": IconMechArm,
  "🐱": IconCat,
  "🦅": IconBird,
  "🛞": IconWheel,
  "⚙": IconGear,
  "🔧": IconWrench,
  "🛠": IconTools,
  "👑": IconCrown,
  "🎨": IconPalette,
  "🗡": IconSword,
  "⚔": IconSwords,
  "🔱": IconTrident,
  "🏜": IconDunes,
  "🍃": IconLeaf,
  "🌿": IconLeaf, // 与 🍃 同形：单色线描下两片叶子本就分不开
  "🌸": IconFlower,
  "🛸": IconUfo,
  "🏎": IconCar,
  "📦": IconPackage,
  "🗄": IconCabinet,
  "🛡": IconCabinet, // 护盾与"收藏柜"语义在本项目同域（虚拟藏品分区），合并到柜
  "🎈": IconBalloon,
  "🚀": IconRocket,
  "🔥": IconFlame,
  "🏞": IconLandscape,
  "📘": IconBook,
  "📕": IconBook,
  "📗": IconBook,
  "📙": IconBook, // 四色说明书共用一本书形，区分靠各自的渐变底
  "⭐": IconStar,
  "🌟": IconStarGlow,
  "✨": IconSpark,
  "🌠": IconShootingStar,
  "🌌": IconStarGlow,
  "☄": IconComet,
  "🛥": IconShip,
  "🎿": IconSki,
  "🛰": IconSatellite,
  "🏪": IconShop,
  "🏭": IconFactory,
  "🎪": IconTent,
  "🔭": IconTelescope,
  "📸": IconCamera,
  // 通知类型的渐变占位封面（NotificationsLoader 的 glyph 字段，同键同源）
  "❤️": IconHeart,
  "💬": IconComment,
  "👤": IconUser,
  "📢": IconMegaphone,
  "🔍": IconSearch,
};

/** 查占位图形；未知键回落 IconSpark（永不返回空，保证不破图） */
export function coverArtOf(emoji?: string | null): FC<IconProps> {
  if (!emoji) return IconSpark;
  return COVER_ART_MAP[emoji.replace(VS16, "")] ?? IconSpark;
}

/**
 * ---------- 占位底的"色量"（2026-10-24 他定调：底图颜色不要违和，跟背景融在一起） ----------
 * 原形态是满透明度 135° 渐变直接铺一张，等于每张藏品在页面上拍了一块品牌红/深蓝，
 * 白卡与灰底都被它抢走。现在把藏品自己的颜色**降成淡染**叠在页面底色上：
 * 同色系仍保留（藏品之间还认得出），但页面底色从底下透上来，不再是一整块色板。
 */
const TINT_FROM = 0.13;
const TINT_TO = 0.22;
/** 兜底墨色：两端都太浅时（如游客头像 ["#d9d9d9","#f0f0f0"]）用它，保证图形不会"浅字压浅底" */
const NEUTRAL_INK = "rgba(51,51,51,0.62)";
/** 判"太浅"的亮度线（sRGB 加权和 0–255） */
const INK_TOO_LIGHT = 170;

type Rgb = [number, number, number];

function rgbOf(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null; // 简写色/脏值一律当"拿不到"，不猜
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const lum = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** 占位淡染底；拿不到合法双色就返回 undefined，交回 .lm-cover 的中性底（不破图路径不变） */
export function coverTint(gradient?: [string, string]): string | undefined {
  const stops = (gradient ?? []).map(rgbOf);
  if (stops.length < 2 || stops.some((s) => !s)) return undefined;
  const [from, to] = stops as [Rgb, Rgb];
  return `linear-gradient(135deg, ${rgba(from, TINT_FROM)} 0%, ${rgba(to, TINT_TO)} 100%)`;
}

/**
 * 图形墨色 = 藏品渐变两端里**更暗的那个原色**。
 * 为什么换算法：底从满色降到 13%~22% 淡染后，原来的"深底给白线"逻辑整个反了——
 * 白线压在淡底上几乎看不见。同色系取深者 → 底色浅、图形深，且天然与藏品自己的色相同族。
 * 两端都浅过阈值（游客头像那种浅灰兜底）退回中性墨，避免"浅字压浅底"。
 */
export function coverArtInk(gradient?: [string, string]): string {
  const stops = (gradient ?? [])
    .map(rgbOf)
    .filter((s): s is Rgb => Boolean(s));
  if (!stops.length) return NEUTRAL_INK;
  const darkest = stops.reduce((a, b) => (lum(b) < lum(a) ? b : a));
  return lum(darkest) > INK_TOO_LIGHT ? NEUTRAL_INK : rgba(darkest, 1);
}

/** 供 Cover 一次取齐（图形 + 墨色 + 淡染底） */
export function coverArt(cover?: CoverStyle | null): {
  Art: FC<IconProps>;
  ink: string;
  background: string | undefined;
} {
  return {
    Art: coverArtOf(cover?.emoji),
    ink: coverArtInk(cover?.gradient),
    background: coverTint(cover?.gradient),
  };
}
