/**
 * ============================================================
 * 乐模 LEMO —— zod 数据契约（M2 后端接入）
 * ============================================================
 * 作用：PocketBase 远程行 → 前端类型（types.ts）的边界校验。
 *   - 远程数据不可信：任何一行解析失败只丢弃该行，不让整页崩溃
 *     （延续首版"五态齐全、坏数据防御"的鲁棒性原则）；
 *   - PB 的空字符串/null 与前端 optional 字段的差异在此统一归一化；
 *   - types.ts 仍是唯一数据契约，本文件只负责"校验并归一化"。
 */
import { z } from "zod";
import type { CabinetStatus } from "./types";

/** PB 空字符串 / null → undefined（前端为可选字段） */
const textOpt = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().optional());
const numOpt = z.preprocess((v) => (v == null ? undefined : v), z.number().optional());
const boolOpt = z.preprocess((v) => (v == null ? undefined : v), z.boolean().optional());
/** PB json 字段未设置时为 null → undefined */
const json = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v == null ? undefined : v), s);

export const coverSchema = z.object({
  gradient: z.tuple([z.string(), z.string()]),
  emoji: z.string().optional(),
});
const coverDef = json(coverSchema).default({ gradient: ["#e6eaf0", "#f2f5f8"] });

/* ---------- 数字展柜 ---------- */

/**
 * 旧状态值 → 新四值归一（映射规则单一来源）：
 *   building(制作中)→stash(堆积中)、sealed(未开封)→display(收藏展示)。
 * 消费点：本文件 zod 边界 / api/cabinet.ts 与 useCabinetData 的 localStorage
 *   直读行 / AddItemSheet 草稿恢复；远程存量行由 backend/pb_migrations 同规则迁移。
 * 缺省/未知值兜底为 stash（宁可归入堆积，也不整行丢弃）。
 */
export function normalizeCabinetStatus(v: unknown): CabinetStatus {
  if (v === "building") return "stash";
  if (v === "sealed") return "display";
  if (v === "display" || v === "reserved" || v === "stash" || v === "done") return v;
  return "stash";
}

export const ownedModelSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  modelName: z.string(),
  brand: textOpt,
  status: z.preprocess(normalizeCabinetStatus, z.enum(["display", "reserved", "stash", "done"])),
  cover: coverDef,
  addedAt: z.string(),
  boxes: z.number().default(1),
  price: numOpt,
  progress: numOpt,
  note: textOpt,
  buildLog: json(z.array(z.string())).optional(),
});

export const virtualCollectibleSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  modelName: z.string(),
  modelId: z.string(),
  mode: z.enum(["quick", "free"]),
  completedAt: z.string(),
  cover: coverDef,
  achievementIds: json(z.array(z.string())).default([]),
});

export const collectionBlockSchema = z.object({
  id: z.string(),
  kind: z.enum(["title", "paragraph", "models", "wishlist", "banner", "divider"]),
  text: textOpt,
  modelIds: json(z.array(z.string())).optional(),
  wishes: json(
    z.array(
      z.object({
        id: z.string(),
        modelName: z.string(),
        brand: textOpt,
        cover: coverDef,
        note: textOpt,
      })
    )
  ).optional(),
  cover: json(coverSchema).optional(),
});

export const collectionSetSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  ownerHandle: z.string(),
  title: z.string(),
  subtitle: textOpt,
  cover: coverDef,
  blocks: json(z.array(collectionBlockSchema)).default([]),
  updatedAt: z.string(),
  isPublic: z.boolean().default(true),
});

/* ---------- 消息通知 ---------- */

export const notificationSchema = z.object({
  id: z.string(),
  kind: z.enum(["like", "favorite", "follow", "comment", "system"]),
  actorName: textOpt,
  actorAvatar: json(coverSchema).optional(),
  text: z.string(),
  time: z.string(),
  postId: textOpt,
});

/* ---------- 用户发布的帖子 ---------- */

export const postCommentSchema = z.object({
  id: z.string(),
  authorName: z.string(),
  text: z.string(),
  time: z.string(),
});

export const postSchema = z.object({
  id: z.string(),
  board: z.string(),
  kind: z.enum(["gallery", "text"]),
  title: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorAvatar: coverDef,
  time: z.string(),
  lastReplyTime: z.string(),
  likes: z.number().default(0),
  views: z.number().default(0),
  excerpt: textOpt,
  covers: json(z.array(coverSchema)).default([]),
  tags: json(z.array(z.string())).default([]),
  comments: json(z.array(postCommentSchema)).default([]),
  isAd: boolOpt,
  adLabel: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(["广告", "赞助"]).optional()),
  linkedModelId: textOpt,
  linkedSetIds: json(z.array(z.string())).optional(),
  featured: boolOpt,
});

/* ---------- 拼装会话 ---------- */

export const buildSessionSchema = z.object({
  modelId: z.string(),
  stepIndex: z.number().default(0),
  speed: z.number().default(1),
  mode: z.enum(["quick", "free"]).default("quick"),
  skippedStepIds: json(z.array(z.string())).optional(),
  /* M5-B：layout 用 catch 回落而非 enum 拒绝——存档行须容忍向前迁移，
     新客户端写入 "byPart" 被旧枚举判非法会整行丢弃（stepIndex 一起丢，
     比布局回退伤害大）；未知值/缺省一律回落 "linear" */
  layout: json(z.enum(["linear", "byPart"]).catch("linear")).optional(),
  stepOrder: json(z.array(z.string())).optional(),
  completedAt: textOpt,
  updatedAt: z.string(),
});

/** 行校验：失败返回 null（调用方丢弃该行，不抛异常） */
export function parseRow<T>(schema: z.ZodType<T>, row: unknown): T | null {
  const res = schema.safeParse(row);
  return res.success ? res.data : null;
}

/** 批量行校验：丢弃坏行 */
export function parseRows<T>(schema: z.ZodType<T>, rows: unknown[]): T[] {
  return rows.map((r) => parseRow(schema, r)).filter((v): v is T => v !== null);
}
