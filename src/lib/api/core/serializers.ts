import type {
  BuildSessionState,
  CollectionSet,
  CoverStyle,
  OwnedModel,
  Post,
  VirtualCollectible,
} from "../../types";
import type { Row } from "./records";
import { currentOwnerHandle, currentOwnerId } from "./identity";
import { sessionHandle } from "../../pocketbase";

/* ---------- 序列化：前端类型 → PB 行 ---------- */
/* 约定：可选字段一律补默认值（空串/空数组/0/true），PB 列不接受 undefined；
   legacyId 恒为前端稳定 ID，读取端经 withId 映射回 id（规范 §04.2）。
   归属字段（ownerId/authorId/ownerHandle）一律盖当前会话身份（currentOwnerId），
   不信任传入对象的值——保证"我的数据"恒归当前登录用户，且一次性迁移的存量
   localStorage 行（ownerId 曾是 u1）也在写穿时重新归属到会话 ID。 */

/** 实体藏品 → PB 行：brand/note 空串兜底、boxes 默认 1、price/progress/buildLog 允许 null。
 *  批次3④：cover 列剔除 url —— 图片唯一真相源是 photo 文件字段（读取时 getURL 派生），
 *  url 入库会在服务器地址变化后变成陈旧死链。 */
export function serializeOwnedModel(m: OwnedModel): Row {
  const { url: _coverUrl, ...cover } = m.cover ?? { gradient: ["#e6eaf0", "#f2f5f8"] as [string, string] };
  return {
    legacyId: m.id,
    ...(m.isPublic !== undefined ? { isPublic: m.isPublic } : {}),
    ownerId: currentOwnerId(),
    modelName: m.modelName,
    ...(m.kitId !== undefined ? { kitId: m.kitId } : {}),
    ...(m.productLine !== undefined ? { productLine: m.productLine } : {}),
    ...(m.marketPartIds !== undefined ? { marketPartIds: m.marketPartIds } : {}),
    brand: m.brand ?? "",
    status: m.status,
    cover,
    addedAt: m.addedAt,
    boxes: m.boxes ?? 1,
    price: m.price ?? null,
    progress: m.progress ?? null,
    note: m.note ?? "",
    /* 指南 11 公开制作说明：公开列，不进 cabinetprivacy 的隐藏名单 */
    craftNote: m.craftNote ?? "",
    buildLog: m.buildLog ?? null,
  };
}

/** 虚拟收藏 → PB 行：achievementIds 默认空数组（成就为可选挂载）。
 *  批次5⑤：cover 列剔除 url——图片唯一真相源是 photo 文件字段（对齐
 *  serializeOwnedModel 批次3④；此前漏剥属不一致，url 入库会变陈旧死链）。 */
export function serializeVirtual(v: VirtualCollectible): Row {
  const { url: _coverUrl, ...cover } = v.cover ?? { gradient: ["#e6eaf0", "#f2f5f8"] as [string, string] };
  return {
    legacyId: v.id,
    ...(v.isPublic !== undefined ? { isPublic: v.isPublic } : {}),
    ownerId: currentOwnerId(),
    modelName: v.modelName,
    modelId: v.modelId,
    mode: v.mode,
    completedAt: v.completedAt,
    cover,
    achievementIds: v.achievementIds ?? [],
  };
}

/** 收藏集 → PB 行：subtitle 空串、blocks 空数组、isPublic 默认私密 */
export function serializeSet(s: CollectionSet): Row {
  return {
    legacyId: s.id,
    ownerId: currentOwnerId(),
    ownerHandle: currentOwnerHandle(s.ownerHandle),
    title: s.title,
    subtitle: s.subtitle ?? "",
    cover: s.cover,
    blocks: s.blocks ?? [],
    updatedAt: s.updatedAt,
    isPublic: s.isPublic === true,
  };
}

/** 帖子 → PB 行：计数默认 0、数组默认空、广告与关联字段默认空值（§08.2 标识不丢）。
 *  批次5⑤：covers 逐元素剔除 url——图片唯一真相源是 photo 文件字段（读取端
 *  derivePhotoUrl 派生回填 covers[0].url；url 入库会在服务器地址变化后变陈旧死链）。 */
export function serializePost(p: Post): Row {
  return {
    legacyId: p.id,
    board: p.board,
    ...(p.kitId !== undefined ? { kitId: p.kitId } : {}),
    kind: p.kind,
    title: p.title,
    authorId: currentOwnerId(),
    authorName: p.authorName,
    authorAvatar: p.authorAvatar,
    time: p.time,
    lastReplyTime: p.lastReplyTime,
    likes: p.likes ?? 0,
    views: p.views ?? 0,
    excerpt: p.excerpt ?? "",
    covers: (p.covers ?? []).map(({ url: _u, ...c }) => c),
    tags: [...(p.tags ?? []), ...(p.siteTags ?? [])],
    comments: p.comments ?? [],
    isAd: p.isAd ?? false,
    adLabel: p.adLabel ?? "",
    linkedModelId: p.linkedModelId ?? "",
    linkedSetIds: p.linkedSetIds ?? null,
    featured: p.featured ?? false,
  };
}

/**
 * **新建**帖子行 = serializePost + 显式 status='published'。
 * status/removedAt/modNote 刻意不进 serializePost 白名单（pinned/essence/repliesCount
 * 同款教义）：编辑回写带上 status 会让作者把 draft 直接改回 published 跳过复审、
 * 把 removed 拽回公开——结构性免疫比依赖 moderation 钩子回滚更稳。
 * 但新建时必须显式给值：SelectField 缺省是**空串**，而迁移 1793132800 把 listRule
 * 收窄成 `status='published'`，空串行对所有人不可见 = 发出去就石沉大海。
 */
export function serializeNewPost(p: Post): Row {
  return { ...serializePost(p), status: "published" };
}

/**
 * **自动草稿**行 = serializePost + 显式 status='draft'（批次14 发帖自动存草稿）。
 * 与 serializeNewPost 的差别只有状态：草稿对所有人不可见（迁移 1793132800 的
 * list/view 规则只放行 published 或作者本人），既不进公开流也不进审核队列。
 * ⚠️ 作者"发布"一条自动草稿走的是**另建一行 published + 删掉这行影子草稿**，
 *   不是把本行改成 published——moderation.pb.js R6 只放行 draft→pending 一个
 *   转移（防自恢复/自隐身/跳过复审），服务端策略不为 convenience 让步。
 */
export function serializeDraftPost(p: Post): Row {
  return { ...serializePost(p), status: "draft" };
}

/** 评论 → PB 行（批次3 独立集合）：authorId 盖当前会话身份（服务端隔离键，
 *  update/delete 规则 authorId=@request.auth.id 据此放行本人）；legacyId 为前端稳定 id。 */
export function serializeComment(c: {
  id: string;
  postId: string;
  authorName: string;
  authorAvatar?: CoverStyle;
  text: string;
  time: string;
  parentId?: string;
  replyToHandle?: string;
  authorHandle?: string;
  /** 评论目标类型：post（帖子，缺省）/ mod_part（改件作品）；迁移 1797100000 */
  targetType?: string;
}): Row {
  return {
    legacyId: c.id,
    postId: c.postId,
    targetType: c.targetType ?? "post",
    authorId: currentOwnerId(),
    authorName: c.authorName,
    authorAvatar: c.authorAvatar ?? null,
    text: c.text,
    time: c.time,
    // 批次9 楼层化三件：空串 = 顶层楼层/无回复目标（PB 列默认空串同款语义）；
    // authorHandle 缺省盖当前会话 handle（快照语义，迁移 1792700800 头注释）
    parentId: c.parentId ?? "",
    replyToHandle: c.replyToHandle ?? "",
    authorHandle: c.authorHandle ?? sessionHandle() ?? "",
  };
}

/** 会话 → PB 行：ownerId 盖当前会话身份（服务端按此列区分设备归属） */
export function serializeSession(s: BuildSessionState): Row {
  return {
    ownerId: currentOwnerId(),
    modelId: s.modelId,
    stepIndex: s.stepIndex,
    speed: s.speed,
    mode: s.mode,
    skippedStepIds: s.skippedStepIds ?? null,
    // M5-B 布局两列（PB build_sessions 需含 layout/stepOrder 字段，见 backend/setup.mjs）
    layout: s.layout ?? null,
    stepOrder: s.stepOrder ?? null,
    completedAt: s.completedAt ?? null,
    updatedAt: s.updatedAt,
  };
}
