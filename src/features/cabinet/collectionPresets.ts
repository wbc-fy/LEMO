/**
 * ============================================================
 * 收藏域封面预设常量（四组，2026-10 模块化重构归拢）
 * ============================================================
 * 为什么用渐变 + emoji 占位：演示版无真实图片资产；渐变保证视觉区分度、
 *   emoji 传达主题语义，且零网络依赖。正式版替换为图片 URL 时
 *   只改本文件，表单契约（coverIndex 索引选择）不变。
 * 来源：PRESET_COVERS 原在 AddItemSheet.tsx；其余三组原在
 *   CollectionEditor.tsx；逐字迁移，仅补齐用途注释。
 */
import type { CoverStyle } from "@/lib/types";

/** 模拟"拍照"的预设封面（真实版调用相机/相册；这里用渐变+emoji 占位） */
export const PRESET_COVERS: CoverStyle[] = [
  { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
  { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
  { gradient: ["#7f1d1d", "#dc2626"], emoji: "🗡️" },
  { gradient: ["#14532d", "#4ade80"], emoji: "🌿" },
  { gradient: ["#312e81", "#a5b4fc"], emoji: "🛸" },
  { gradient: ["#701a75", "#e879f9"], emoji: "🦾" },
  { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🏎️" },
  { gradient: ["#44403c", "#a8a29e"], emoji: "📦" },
];

/** 可选横幅封面预设（收藏集 banner 块按添加顺序循环取用） */
export const BANNER_PRESETS: CoverStyle[] = [
  { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🌌" },
  { gradient: ["#7f1d1d", "#f87171"], emoji: "🔥" },
  { gradient: ["#14532d", "#86efac"], emoji: "🏞️" },
  { gradient: ["#312e81", "#a5b4fc"], emoji: "✨" },
];

/** 收藏集封面预设（编辑器封面区 / 提交与预览同源取用） */
export const SET_COVER_PRESETS: CoverStyle[] = [
  { gradient: ["#1e3a8a", "#60a5fa"], emoji: "📘" },
  { gradient: ["#7f1d1d", "#dc2626"], emoji: "📕" },
  { gradient: ["#14532d", "#4ade80"], emoji: "📗" },
  { gradient: ["#713f12", "#fcd34d"], emoji: "📙" },
];

/** 手动录入心愿时的封面预设（星星主题渐变） */
export const WISH_COVER_PRESETS: CoverStyle[] = [
  { gradient: ["#312e81", "#a5b4fc"], emoji: "⭐" },
  { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🌠" },
  { gradient: ["#701a75", "#e879f9"], emoji: "✨" },
  { gradient: ["#713f12", "#fcd34d"], emoji: "🌟" },
];
