/**
 * api 包内核 —— 共享工具与远程启动链（数据访问层拆分模块 1/8）
 * 为什么存在：原 api.ts 单文件混合「工具 + 启动 + 七域」；七个域文件全部依赖
 *   本文件的 mock 回落 / 远程查询 / 序列化 / 写穿原语。先沉底是防循环依赖的
 *   先决步骤（migrateAndPull 用到全部 5 个序列化器，放域文件则 core→域 = 循环）。
 * 职责：delay/mockReturn/result（mock 回落兜底）、Row/q/withId/mergeById/rk/
 *   listRows/rowByLegacyId（远程查询原语）、derivePhotoUrl/uploadPhoto（photo
 *   文件字段原语，批次5⑤ 沉底：posts/cabinet 两域共用且域间禁止互 import）、
 *   mapUserRow（users 行 → User 共享映射，
 *   批次4 沉底：users/follows 两域共用且域间禁止互 import）、序列化器 ×5
 *   （前端类型 → PB 行）、remoteBoot（探测 → 登录 → 迁移/拉取）、
 *   upsertSession/syncInteraction（写穿原语）、demoLocal（mock 垫底门控，
 *   批次8：仅离线回落/本地演示放行，生产远程一律真实数据）。
 * 不管什么：任何域业务函数（见各域文件）；公开面仅 remoteBoot —— 本文件其余
 *   导出均为"包内导出"供域文件 import，index.ts 不 re-export（内部工具不泄入公开面）。
 * 防循环规则：本文件只 import config/mock/pocketbase/schemas/types/utils 六个叶子。
 */
import { INTERACTION_EVENT, apiConfig, buildConfig, storageKeys } from "../config";
import { compressImageFile } from "../image";
import { CURRENT_USER_ID, findUserByHandle } from "../mock";
import {
  ensureSession,
  isDemoSession,
  isLocalBackend,
  isServer,
  pb,
  pbPublic,
  remoteAvailable,
  sessionHandle,
  sessionUserId,
} from "../pocketbase";
import { buildSessionSchema, parseRows } from "../schemas";
import type {
  BuildSessionState,
  CollectionSet,
  CoverStyle,
  ModelPhoto,
  OwnedModel,
  Post,
  User,
  VirtualCollectible,
} from "../types";
import { storageGet, storageSet } from "../utils";
import { completeInteraction, readPendingInteractions, writeInteractionIds, type InteractionKind } from "./interaction-storage";

/* ---------- 内部工具（mock 回落路径） ---------- */

/** 模拟网络延迟（仅 mock 回落路径使用） */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 统一的 mock 返回：延迟 + 深拷贝，避免调用方意外修改原始数据 */
async function mockReturn<T>(data: T): Promise<T> {
  if (apiConfig.mockLatencyMs > 0) await delay(apiConfig.mockLatencyMs);
  // structuredClone 在目标浏览器不可用时降级为直接返回（数据只读为主，风险低）
  try {
    return typeof structuredClone === "function" ? structuredClone(data) : data;
  } catch {
    return data;
  }
}

/** 远程模式直接返回（无人为延迟）；mock 模式保留模拟延迟与深拷贝 */
async function result<T>(data: T, remote: boolean): Promise<T> {
  return remote ? data : mockReturn(data);
}

/**
 * mock 数据的深拷贝出口，**不带模拟延迟**。
 * 给"数据本来就打包在 JS 里、却仍走 mockReturn"的静态目录用（build.ts 的型号库/
 * 成就表）：那里模拟网络毫无意义，用户却每次进页面都白等 `mockLatencyMs`（250ms）。
 * 深拷贝必须保留——少了它，消费方一改返回值就污染全局 mock 源，下次读到脏数据。
 */
async function mockClone<T>(data: T): Promise<T> {
  try {
    return typeof structuredClone === "function" ? structuredClone(data) : data;
  } catch {
    return data;
  }
}

/* ---------- 内部工具（远程路径） ---------- */

type Row = Record<string, unknown>;

/** PB filter 字符串安全引号（转义反斜杠与双引号） */
function q(v: string): string {
  return `"${String(v).replace(/[\\"]/g, "\\$&")}"`;
}

/** 远程行 → 前端行：legacyId（客户端稳定 ID）映射回 id */
function withId(row: Row): Row {
  const legacy = row.legacyId;
  return typeof legacy === "string" && legacy ? { ...row, id: legacy } : row;
}

/** 按 id 合并去重（primary 优先在前：用户新数据置顶，mock 内容垫底） */
function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of [...primary, ...secondary]) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** 每次请求唯一 requestKey：禁用 SDK 的"同键并发请求自动取消"，避免误伤 */
function rk(): string {
  return `lemo_${Math.random().toString(36).slice(2)}`;
}

/** 远程列表查询（单页 200 条足够演示规模） */
async function listRows(collection: string, filter?: string, sort?: string, fields?: string): Promise<Row[]> {
  const res = await pb()
    .collection(collection)
    .getList<Row>(1, 200, {
      filter: filter ?? "",
      sort: sort ?? "",
      requestKey: rk(),
      ...(fields ? { fields } : {}),
    });
  return res.items;
}

/** 按 legacyId 查一行；仅记录不存在时返回 null */
async function rowByLegacyId(
  collection: string,
  legacyId: string
): Promise<(Row & { id: string }) | null> {
  try {
    return await pb()
      .collection(collection)
      .getFirstListItem<Row & { id: string }>(`legacyId=${q(legacyId)}`, { requestKey: rk() });
  } catch (err) {
    if ((err as { status?: number })?.status === 404) return null;
    throw err;
  }
}

/** photo 文件字段值归一为 filename 数组（批次13④：maxSelect>1 的集合行返回
 *  string[]，maxSelect=1 返回 string——P-I3.0 探针实证数组形；两态通吃） */
function photoNames(row: Row, fieldKey = "photo"): string[] {
  const v = row[fieldKey];
  if (typeof v === "string") return v ? [v] : [];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string" && Boolean(x));
  return [];
}

/**
 * 批次5⑤：photo 文件字段 → 绝对 URL 派生（posts/virtual_collectibles/owned_models
 * 三集合共用）。⚠️ 必须从原始行取 filename——zod 解析后的对象已把 photo 等
 * 契约外列剥掉（cabinet.ts getOwnedModels 批次3 先例）；getURL 需要行的
 * collectionId/id，同样只能来自原始行。无照片/派生失败返回空串（封面回落渐变）。
 * 批次13③：+thumb 可选档（迁移 1793046400 thumbs=["640x0","1080x0"]，Wx0 定宽等比
 * P-I1b 实证；deriveAvatarUrl 192x192 同款 getURL 第三参）；多图行取首元素
 * （posts 单图零变化；展柜多图的逐图派生走 derivePhotoList）。
 */
function derivePhotoUrl(row: Row, thumb?: string): string {
  try {
    const filename = photoNames(row)[0] ?? "";
    if (!filename) return "";
    // 批次14：直链走 pbPublic（浏览器可达基址）——RSC 派生给 <img> 消费，
    // 用 pb()（LEMO_PB_SERVER_URL 容器内网）会让生产图片全挂（数据面/消费面分离）
    return pbPublic().files.getURL(row, filename, thumb ? { thumb } : undefined);
  } catch {
    return "";
  }
}

/**
 * 批次13④：photo 多文件字段 → ModelPhoto[] 三档派生（展柜域专用，读取端派生
 * 不入库——avatar.url 同款教义）。url=640x0 列表小图 / urlLg=1080x0 详情大图 /
 * urlFull=原图直链（灯箱「查看原图」）。单图行天然兼容（返回单元素数组）。
 */
function derivePhotoList(row: Row, fieldKey = "photo"): ModelPhoto[] {
  try {
    return photoNames(row, fieldKey).map((filename) => ({
      filename,
      // 批次14：同 derivePhotoUrl——直链恒走 pbPublic（消费面），拉取才走 pb()（数据面）
      url: pbPublic().files.getURL(row, filename, { thumb: "640x0" }),
      urlLg: pbPublic().files.getURL(row, filename, { thumb: "1080x0" }),
      urlFull: pbPublic().files.getURL(row, filename),
    }));
  } catch {
    return [];
  }
}

/**
 * 批次10：users.avatar 文件字段 → 头像绝对 URL（mapUserRow 专用，头像双轨的真图轨）。
 * 与 derivePhotoUrl 同款教义（filename 只从原始行取、失败空串回落渐变），差异：
 *   - 字段名 avatar（users 内置 file 字段，迁移 1792787200 收紧选项：svg 剔除/avif 补入）；
 *   - 带 ?thumb=192x192（迁移配置的头像档位，覆盖 ≤96px CSS @2x——列表/楼层小头像省流；
 *     GIF 缩略取首帧静态化，v1 取舍，迁移头注释留痕）。
 */
function deriveAvatarUrl(rec: Row): string {
  try {
    const filename = typeof rec.avatar === "string" ? rec.avatar : "";
    if (!filename) return "";
    // 批次14：头像直链同款消费面教义（RSC 页作者头像此前同样受容器内网基址影响）
    return pbPublic().files.getURL(rec, filename, { thumb: "192x192" });
  } catch {
    return "";
  }
}

/** users 行 → 头像 CoverStyle（真图 url 盖预设渐变，mapUserRow 同款双轨教义）。
 *  导出供改件目录作者富化复用——头像派生单源，不散写。 */
function deriveAvatarCover(rec: Row): CoverStyle {
  const style = rec.avatarStyle as CoverStyle | undefined;
  const base =
    style && Array.isArray(style.gradient) && style.gradient.length === 2 ? style : FALLBACK_AVATAR;
  const url = deriveAvatarUrl(rec);
  return url ? { ...base, url } : base;
}

/**
 * 批次3④ 首创（cabinet.ts），批次5⑤ 沉底共享（posts 发布传图 / 虚拟收藏换封面）。
 * 上传 photo 文件字段（两步写：数据行走 JSON、文件单独 multipart PATCH）。
 * 为什么两步：JSON 路径类型语义已被序列化器验证；全字段 multipart 需把 json/number/
 * null 手工转字符串，PB 绑定器边角行为多。photo-only FormData 只触一个 file 字段，
 * 零歧义。单文件字段替换即覆盖（PB 自动删旧图）。
 * 失败返回 null（主记录已保存成功，封面回落渐变占位——静默降级不打断入库流程）。
 * 批次10：fieldKey 参数化（默认 "photo" 零破坏既有调用；users 头像传 "avatar"）。
 * 批次13③：入口统一 compressImageFile（全仓唯一 multipart 出口单点接入，7 调用方
 * 零 diff；GIF/小图/异常直通——image.ts 头注释即取舍记录）。返回 url 保持**原图**
 * 直链（本地副本回填/头像消费端各自派生 thumb：mapUserRow 走 deriveAvatarUrl 192）。
 */
async function uploadPhoto(
  collection: string,
  recordId: string,
  file: File,
  fieldKey = "photo"
): Promise<{ url: string } | null> {
  try {
    const compressed = await compressImageFile(file);
    const fd = new FormData();
    fd.append(fieldKey, compressed, compressed.name || `cover_${Date.now()}.jpg`);
    const row = await pb()
      .collection(collection)
      .update<Record<string, unknown>>(recordId, fd);
    const filename = photoNames(row, fieldKey)[0] ?? "";
    if (!filename) return null;
    return { url: pb().files.getURL(row, filename) };
  } catch {
    return null;
  }
}

/**
 * 批次13④：多文件上传（同键多次 append，PB 接受——P-I4.1 九图一次 200 实证）。
 * 逐张 compressImageFile（webp 输出仍在 mime 白名单）；REPLACE 语义（P-I3.b：
 * photo= 键整体替换文件集）由调用方经 applyPhotoEdit 管理 kept 重传。
 * 返回三档派生 photos（响应行直出）；失败 null 静默（uploadPhoto 同款降级教义）。
 */
async function uploadPhotoMulti(
  collection: string,
  recordId: string,
  files: File[],
  fieldKey = "photo"
): Promise<{ photos: ModelPhoto[] } | null> {
  try {
    if (!files.length) return { photos: [] };
    const fd = new FormData();
    for (const f of files) {
      const cf = await compressImageFile(f);
      fd.append(fieldKey, cf, cf.name || `photo_${Date.now()}.jpg`);
    }
    const row = await pb()
      .collection(collection)
      .update<Row>(recordId, fd, { requestKey: rk() });
    return { photos: derivePhotoList(row, fieldKey) };
  } catch {
    return null;
  }
}

/** 批次13④：图片编辑意图（saveOwnedModel/saveVirtualPhotos 共用契约）。
 *  keep/remove 用服务端 filename（ModelPhoto.filename），add 为本地新图。 */
interface PhotoEdit {
  /** 保留的既有图（REPLACE 语义下需 fetch-blob 重传，见 applyPhotoEdit） */
  keep: string[];
  /** 删除的既有图（无新增时走 photo- 文本值轻量路径） */
  remove: string[];
  /** 新增本地图（有新增时 keep 一并重传，remove 自然被替换语义排除） */
  add: File[];
  /** 纯重排（无 add/remove 时按 keep 顺序重传；改件「首图=封面」设封面用，
   *  管理端内容编辑批新增；不传=false，既有调用方零回归） */
  reorder?: boolean;
}

/**
 * 批次13④：把 PhotoEdit 意图落到 PB 文件字段（P-I3 系列探针实证的三条语义路径）：
 * - 未动图（add/remove 皆空）→ null，不发文件键（P-I3.a：不含 photo 键=文件集不变）；
 * - 有新增 → **kept fetch-blob 重传 + add 合并单 PATCH**（P-I3.b REPLACE 语义下
 *   唯一可靠加法，P-I3e 实证路径）；任何 kept 拉取失败 → 整体放弃返回 null
 *   （宁可编辑失败重试，不可静默丢用户的图——数据完整性优先）；
 * - 纯删除 → `photo-` **纯文本值**逐张标记（P-I3c3 实证；⚠️ 文件形态 Blob 无效
 *   P-I3c2）。重传后文件名会变（服务端重命名），响应行是最终真相源。
 */
async function applyPhotoEdit(
  collection: string,
  recordId: string,
  edit: PhotoEdit,
  fieldKey = "photo",
  baseUpdated?: string
): Promise<Row | null> {
  if (!edit.add.length && !edit.remove.length && !edit.reorder) return null;
  try {
    const fd = new FormData();
    if (edit.add.length) {
      if (edit.keep.length) {
        const row = await pb().collection(collection).getOne<Row>(recordId, { requestKey: rk() });
        for (const name of edit.keep) {
          // getURL 第三参是 FileOptions({thumb?})；文件直链路径与字段名无关，不传
          const res = await fetch(pb().files.getURL(row, name));
          if (!res.ok) return null; // kept 拉取失败：整体放弃（不静默丢图）
          fd.append(fieldKey, await res.blob(), name);
        }
      }
      for (const f of edit.add) {
        const cf = await compressImageFile(f);
        fd.append(fieldKey, cf, cf.name || `photo_${Date.now()}.jpg`);
      }
    } else if (edit.reorder && edit.keep.length) {
      /* 纯重排：keep 顺序即终态顺序（REPLACE 语义），kept 逐张 fetch-blob 重传；
         任一拉取失败整体放弃（不静默丢图，add 路径同款教义） */
      const row = await pb().collection(collection).getOne<Row>(recordId, { requestKey: rk() });
      for (const name of edit.keep) {
        const res = await fetch(pb().files.getURL(row, name));
        if (!res.ok) return null;
        fd.append(fieldKey, await res.blob(), name);
      }
    } else {
      for (const name of edit.remove) fd.append(`${fieldKey}-`, name);
    }
    return await pb().collection(collection).update<Row>(recordId, fd, {
      requestKey: rk(),
      // B5 版本基线走 query（multipart body 不经 JSON  bind，query 恒可达钩子）
      query: baseUpdated ? { expectedUpdatedAt: baseUpdated } : undefined,
    });
  } catch {
    return null;
  }
}

/* ---------- 共享映射：PB users 行 → 前端 User（批次4 沉底） ---------- */
/* 为什么放 core：users.mapRecordToUser 与 follows.getFollowUsers 都需要同一份
   行映射，而域文件间禁止互相 import（防循环规则②）→ 与序列化器 ×5 同类，
   共享原语一律沉底内核。真实 stats 由 users.getUserStats 异步补齐（批次4），
   本映射只给同步骨架（列表场景不需要 stats 真值）。 */

/** 缺省头像样式（avatarStyle 缺失/非法时兜底，避免 Cover 组件拿到坏值） */
const FALLBACK_AVATAR: CoverStyle = { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" };

/** 空 stats（远程统计不可用时按 0 诚实展示） */
const EMPTY_STATS: User["stats"] = {
  collections: 0, virtual: 0, sets: 0, posts: 0, following: 0, followers: 0,
};

/** PB users 行 → User（同步）：id/handle/name/bio/verified 直取；avatar 双轨
 *  （批次10：avatar 文件字段真图 url 优先，avatarStyle 预设渐变兜底——Cover 组件
 *  url 优先渲染、onError 回落渐变+emoji 不破图）；gender 空串/非法一律归一「保密」；
 *  stats 对已知 handle（demo/种子）借用 mock 值垫底，其余 0。 */
function mapUserRow(rec: Row): User {
  const handle = typeof rec.handle === "string" ? rec.handle : "";
  const avatar = deriveAvatarCover(rec);
  const gender = rec.gender;
  const mockMatch = handle ? findUserByHandle(handle) : undefined;
  return {
    id: String(rec.id ?? ""),
    handle,
    name: typeof rec.name === "string" && rec.name ? rec.name : handle,
    avatar,
    bio: typeof rec.bio === "string" && rec.bio ? rec.bio : undefined,
    gender: gender === "男" || gender === "女" ? gender : "保密", // PB select 无默认值：空串=保密
    region: typeof rec.region === "string" && rec.region ? rec.region : undefined,
    verified: Boolean(rec.verified), // 邮箱验证位（批次6①）——徽章只读 official
    official: Boolean(rec.official), // 官方认证（超管人工核验，与邮箱验证解耦）
    isAdmin: Boolean(rec.isAdmin), // 1795500000 起 hidden：返回体恒缺 → 此处 false 兜底；真值由 getCurrentUser/listUsersPaged 经 self-flags/user-flags 通道 overlay
    isBanned: Boolean(rec.isBanned), // 同上 hidden；BanKick 改以 realtime 事件触发 + self-flags 取真值
    bannedUntil: typeof rec.bannedUntil === "string" && rec.bannedUntil ? rec.bannedUntil : undefined,
    stats: mockMatch?.stats ?? EMPTY_STATS,
  };
}

/* ---------- 读时作者覆盖（批次10：贴吧式实时联动） ----------
   帖子/评论行的 authorName/authorAvatar/authorHandle 是**发布时快照**，改名/换头像
   后历史内容不联动（贴吧是实时的）。overlayAuthors 收集 authorId 去重后单次
   in-filter 批量查 users（follows.getFollowUsers 先例），命中者用 DB 现值覆盖快照。
   降级教义（R5）：查无此人（mock id/seed 哨兵/已删用户）保留快照——离线兜底；
   查询失败原样返回——快照列就是兜底；每列表 +1 次 users 查询，演示规模可接受。
   应用点：getPosts/getPlazaFeed/getPostById/getPostsByAuthor/getPostsByIds/getComments。 */

/** 带作者快照三件套的行（Post/PostComment 均满足；结构约束只为泛型推导） */
interface AuthorStamped {
  authorId?: string;
  authorName?: string;
  authorAvatar?: CoverStyle | null;
  authorHandle?: string;
}

async function overlayAuthors<T extends AuthorStamped>(rows: T[], userFields?: string): Promise<T[]> {
  if (!rows.length) return rows;
  const ids = [...new Set(rows.map((r) => r.authorId).filter((v): v is string => Boolean(v)))];
  if (!ids.length) return rows;
  try {
    const userRows = await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`, "", userFields);
    if (!userRows.length) return rows;
    const byId = new Map(userRows.map((u) => [String(u.id), mapUserRow(u)]));
    return rows.map((r) => {
      const u = r.authorId ? byId.get(r.authorId) : undefined;
      if (!u) return r; // 快照兜底（mock/seed/已删用户）
      return {
        ...r,
        authorName: u.name || u.handle, // 昵称选填留空时回落 handle（2026-11-24）
        authorAvatar: u.avatar,
        authorHandle: u.handle || r.authorHandle, // handle 不可改（D4）：补空缺不覆现值
      };
    });
  } catch {
    return rows; // 静默降级：快照原样（不空窗不崩页）
  }
}

/* ---------- 身份：当前归属 ID（Phase 2 会话收口） ---------- */

/**
 * 当前归属 ID 的统一出口：有 PB 会话 → 真实用户 ID；mock 模式/未登录 → 演示身份 "u1"。
 * 所有"我的数据"写入（序列化器 ownerId/authorId）与按归属查询一律经此，
 * 换账号体系只此一处（原 serializeSession 注释的"唯一改动点"上移到这里）。
 */
export function currentOwnerId(): string {
  return sessionUserId() ?? CURRENT_USER_ID;
}

/** 当前会话 handle（收藏集 ownerHandle 用）；无会话回落演示 handle "suzaku" */
function currentOwnerHandle(fallback: string): string {
  return sessionHandle() ?? fallback;
}

/**
 * mock 垫底/兜底是否放行（批次8 全站示例内容清理）：仅本地演示环境放行。
 * 判据 = 本地后端 × (RSC 无会话旁路 或 演示会话)：
 * - 生产恒 false——浏览器端 NEXT_PUBLIC_POCKETBASE_URL 与 RSC 端
 *   LEMO_PB_SERVER_URL（容器网络服务名）均非 localhost；生产 demo 壳账号
 *   登录也不放行（isLocalBackend 挡住），mock 内容不再回流生产。
 * - isServer 旁路：RSC（首页/个人主页/官方主页）读不到客户端会话，无法区分
 *   本地演示与本地真实用户 → 本地 RSC 一律放行保演示体验；生产 RSC 靠
 *   isLocalBackend()=false 天然拆除，无泄漏风险。
 * - 客户端函数（展柜/通知等 Loader 消费）：实际判据 = isLocalBackend ×
 *   isDemoSession，与 cabinet 批次3「demo 种子只对演示身份显示」先例一致。
 * 用法：pad = !remote || demoLocal() —— 「离线回落 + 本地演示」两种放行场景；
 * 生产远程分支查询失败给空真实数据（[]/undefined），不再回落 mock。
 */
export function demoLocal(): boolean {
  return isLocalBackend() && (isServer() || isDemoSession());
}

/* ---------- 错误形状判定（批次6 CDP 修复） ---------- */

/**
 * PB 唯一索引冲突判定（create 撞 UNIQUE 时的幂等分支用：toggleFollow/submitReport）。
 * 实测响应形状（REST 探针，PB v0.40.5）：400 + message="Failed to create record."
 * + data.<各冲突字段>.code="validation_not_unique"——**全文不含 "UNIQUE" 字样**
 * （SQLite 原文只进服务端日志）。SDK 0.28 把**整个响应体**挂到 err.response
 * （this.message = this.response.message 可证），字段错误在 err.response.data 下一层；
 * 判定兼容 response 与 response.data 两种嵌套。旧写法 String(err).includes("UNIQUE")
 * 永不命中（重复举报漏英文报错 toast，CDP T4/T6 实证）。String 兜底保留给旧版 PB。
 */
export function isUniqueConflict(err: unknown): boolean {
  const resp = (err as { response?: unknown } | null)?.response;
  const layers = [resp, (resp as { data?: unknown } | null)?.data];
  for (const layer of layers) {
    if (layer && typeof layer === "object") {
      const fields = Object.values(layer as Record<string, unknown>);
      if (fields.some((f) => (f as { code?: string } | null)?.code === "validation_not_unique")) return true;
    }
  }
  return String(err).includes("UNIQUE");
}

/* ---------- 序列化：前端类型 → PB 行 ---------- */
/* 约定：可选字段一律补默认值（空串/空数组/0/true），PB 列不接受 undefined；
   legacyId 恒为前端稳定 ID，读取端经 withId 映射回 id（规范 §04.2）。
   归属字段（ownerId/authorId/ownerHandle）一律盖当前会话身份（currentOwnerId），
   不信任传入对象的值——保证"我的数据"恒归当前登录用户，且一次性迁移的存量
   localStorage 行（ownerId 曾是 u1）也在写穿时重新归属到会话 ID。 */

/** 实体藏品 → PB 行：brand/note 空串兜底、boxes 默认 1、price/progress/buildLog 允许 null。
 *  批次3④：cover 列剔除 url —— 图片唯一真相源是 photo 文件字段（读取时 getURL 派生），
 *  url 入库会在服务器地址变化后变成陈旧死链。 */
function serializeOwnedModel(m: OwnedModel): Row {
  const { url: _coverUrl, ...cover } = m.cover ?? { gradient: ["#e6eaf0", "#f2f5f8"] as [string, string] };
  return {
    legacyId: m.id,
    ownerId: currentOwnerId(),
    modelName: m.modelName,
    brand: m.brand ?? "",
    status: m.status,
    cover,
    addedAt: m.addedAt,
    boxes: m.boxes ?? 1,
    price: m.price ?? null,
    progress: m.progress ?? null,
    note: m.note ?? "",
    buildLog: m.buildLog ?? null,
  };
}

/** 虚拟收藏 → PB 行：achievementIds 默认空数组（成就为可选挂载）。
 *  批次5⑤：cover 列剔除 url——图片唯一真相源是 photo 文件字段（对齐
 *  serializeOwnedModel 批次3④；此前漏剥属不一致，url 入库会变陈旧死链）。 */
function serializeVirtual(v: VirtualCollectible): Row {
  const { url: _coverUrl, ...cover } = v.cover ?? { gradient: ["#e6eaf0", "#f2f5f8"] as [string, string] };
  return {
    legacyId: v.id,
    ownerId: currentOwnerId(),
    modelName: v.modelName,
    modelId: v.modelId,
    mode: v.mode,
    completedAt: v.completedAt,
    cover,
    achievementIds: v.achievementIds ?? [],
  };
}

/** 收藏集 → PB 行：subtitle 空串、blocks 空数组、isPublic 默认 true（新建即公开语义） */
function serializeSet(s: CollectionSet): Row {
  return {
    legacyId: s.id,
    ownerId: currentOwnerId(),
    ownerHandle: currentOwnerHandle(s.ownerHandle),
    title: s.title,
    subtitle: s.subtitle ?? "",
    cover: s.cover,
    blocks: s.blocks ?? [],
    updatedAt: s.updatedAt,
    isPublic: s.isPublic ?? true,
  };
}

/** 帖子 → PB 行：计数默认 0、数组默认空、广告与关联字段默认空值（§08.2 标识不丢）。
 *  批次5⑤：covers 逐元素剔除 url——图片唯一真相源是 photo 文件字段（读取端
 *  derivePhotoUrl 派生回填 covers[0].url；url 入库会在服务器地址变化后变陈旧死链）。 */
function serializePost(p: Post): Row {
  return {
    legacyId: p.id,
    board: p.board,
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
    tags: p.tags ?? [],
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
function serializeNewPost(p: Post): Row {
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
function serializeDraftPost(p: Post): Row {
  return { ...serializePost(p), status: "draft" };
}

/** 评论 → PB 行（批次3 独立集合）：authorId 盖当前会话身份（服务端隔离键，
 *  update/delete 规则 authorId=@request.auth.id 据此放行本人）；legacyId 为前端稳定 id。 */
function serializeComment(c: {
  id: string;
  postId: string;
  authorName: string;
  authorAvatar?: CoverStyle;
  text: string;
  time: string;
  parentId?: string;
  replyToHandle?: string;
  authorHandle?: string;
}): Row {
  return {
    legacyId: c.id,
    postId: c.postId,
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
function serializeSession(s: BuildSessionState): Row {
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

/* ---------- 远程启动：探测 → 登录 → 迁移/拉取 ---------- */

const MIGRATION_KEY = "lemo.migrated.v1";
let bootPromise: Promise<boolean> | null = null;

/**
 * 远程启动（幂等，可被任意 API 调用触发）：健康探测 → 进入远程模式。
 * 读不依赖会话（公开数据匿名可读，登出态也能浏览广场/帖子/公开主页）；
 * 仅客户端在有会话时做一次性迁移 + 拉取（需要归属身份），服务端不碰会话防 SSR 单例污染。
 * 返回是否进入远程模式；失败不缓存（下次调用重新探测，后端晚启动也能自动接入）。
 */
export function remoteBoot(force = false): Promise<boolean> {
  if (!bootPromise || force) {
    bootPromise = (async () => {
      try {
        if (!(await remoteAvailable(force))) return false;
        if (!isServer()) {
          // 客户端：确保会话（首访自动演示登录 / 真实账号复用持久化；登出态返回 null），
          // 有会话才迁移+拉取（写/归属相关一律需要身份）
          await ensureSession();
          await observeInteractionSession();
          if (sessionUserId()) await migrateAndPull();
        }
        return true;
      } catch {
        return false;
      }
    })().then((ok) => {
      if (!ok) bootPromise = null; // 失败允许重试；成功才缓存
      return ok;
    });
  }
  return bootPromise;
}

/** 会话写穿：按 ownerId+modelId upsert（失败静默，本地副本仍在）。
 *  批次5④：build_sessions 已加 UNIQUE(ownerId,modelId)（迁移 1792528004）——
 *  get-then-create 非原子，并发双写（多标签页/fire-and-forget）都查无行同去
 *  create 时输家撞 400 → 重查转 update 重试一次（幂等收敛，照 toggleFollow 先例）。 */
export async function upsertSession(state: BuildSessionState): Promise<void> {
  const filter = `ownerId=${q(currentOwnerId())} && modelId=${q(state.modelId)}`;
  try {
    const data = serializeSession(state);
    const existing = await pb()
      .collection("build_sessions")
      .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
      .catch(() => null);
    if (existing) {
      await pb().collection("build_sessions").update(existing.id, data);
    } else {
      try {
        await pb().collection("build_sessions").create(data);
      } catch {
        // UNIQUE 竞态兜底：对手先插入成功 → 重查其行转 update
        const raced = await pb()
          .collection("build_sessions")
          .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
          .catch(() => null);
        if (raced) await pb().collection("build_sessions").update(raced.id, data);
      }
    }
  } catch {
    /* 弱网静默：本地存档不受影响 */
  }
}

/** 互动写穿按发起时的账号鉴权，换号后留在原账号待同步。 */
export async function syncInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
  if (sessionUserId() !== ownerId) return false;
  const client = pb();
  const options = { headers: { Authorization: client.authStore.token }, requestKey: rk() };
  const filter = `ownerId=${q(ownerId)} && kind=${q(kind)} && postId=${q(postId)}`;
  try {
    const collection = client.collection("user_interactions");
    const existing = await collection.getFirstListItem<Row & { id: string }>(filter, options).catch((err: unknown) => {
      if ((err as { status?: number })?.status === 404) return null;
      throw err;
    });
    if (sessionUserId() !== ownerId) return false;
    if (active && !existing) {
      await collection.create({ ownerId, kind, postId }, options).catch((err: unknown) => {
        if (!isUniqueConflict(err)) throw err;
      });
    } else if (!active && existing) {
      await collection.delete(existing.id, options).catch((err: unknown) => {
        if ((err as { status?: number })?.status !== 404) throw err;
      });
    }
    completeInteraction(ownerId, kind, postId, active);
    return true;
  } catch {
    return false;
  }
}

let observedInteractionSession = false;
let interactionSession: { ownerId: string | null; ready: Promise<void> } | undefined;

/** 登录和换号时按当前账号加载，公开数据的服务端调用不建立订阅。 */
function observeInteractionSession(): Promise<void> {
  const refresh = () => {
    const ownerId = sessionUserId();
    if (interactionSession?.ownerId === ownerId) return;
    interactionSession = { ownerId, ready: ownerId ? reconcileInteractions(ownerId) : Promise.resolve() };
    window.dispatchEvent(new Event(INTERACTION_EVENT));
  };
  if (!observedInteractionSession) {
    pb().authStore.onChange(refresh);
    observedInteractionSession = true;
  }
  refresh();
  return interactionSession?.ready ?? Promise.resolve();
}

export async function syncSessionInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
  if (!(await remoteBoot()) || interactionSession?.ownerId !== ownerId) return false;
  await interactionSession.ready;
  return syncInteraction(kind, postId, active, ownerId);
}

/** 服务端账号真值与本账号待同步意图合并，取消操作也保留到确认。 */
async function reconcileInteractions(ownerId: string): Promise<void> {
  const kinds = ["like", "fav"] as const;
  try {
    const rows = await listRows("user_interactions", `ownerId=${q(ownerId)}`);
    if (sessionUserId() !== ownerId) return;
    for (const kind of kinds) {
      const ids = new Set(rows.flatMap((r) => r.kind === kind && typeof r.postId === "string" ? [r.postId] : []));
      for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
        if (active) ids.add(id);
        else ids.delete(id);
      }
      writeInteractionIds(kind, ownerId, [...ids]);
    }
    window.dispatchEvent(new Event(INTERACTION_EVENT));
  } catch { /* 拉取失败保留本账号的本地副本 */ }
  for (const kind of kinds) {
    for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
      if (sessionUserId() !== ownerId) return;
      if (readPendingInteractions(ownerId, kind)[id] === active) {
        await syncInteraction(kind, id, active, ownerId);
      }
    }
  }
}

/** 一次性迁移 + 每次启动拉取（仅客户端执行） */
async function migrateAndPull(): Promise<void> {
  /* ① 一次性迁移：localStorage 存量用户数据 → 服务器（按 legacyId 幂等跳过） */
  if (!storageGet<boolean>(MIGRATION_KEY, false)) {
    const owned = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
    for (const m of owned) {
      try {
        if (!(await rowByLegacyId("owned_models", m.id))) {
          await pb().collection("owned_models").create(serializeOwnedModel(m));
        }
      } catch { /* 单行失败不阻塞其余 */ }
    }
    const virtuals = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []);
    for (const v of virtuals) {
      try {
        if (!(await rowByLegacyId("virtual_collectibles", v.id))) {
          await pb().collection("virtual_collectibles").create(serializeVirtual(v));
        }
      } catch { /* 同上 */ }
    }
    const sets = storageGet<CollectionSet[]>(storageKeys.userSets, []);
    for (const s of sets) {
      try {
        if (!(await rowByLegacyId("collection_sets", s.id))) {
          await pb().collection("collection_sets").create(serializeSet(s));
        }
      } catch { /* 同上 */ }
    }
    const posts = storageGet<Post[]>(storageKeys.localPosts, []);
    for (const p of posts) {
      try {
        if (p?.id && !(await rowByLegacyId("posts", p.id))) {
          // serializeNewPost：缺 status 的行在新读规则下对所有人不可见（迁移 1793132800）
          await pb().collection("posts").create(serializeNewPost(p));
        }
      } catch { /* 同上 */ }
    }
    const sessions = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
    for (const s of sessions) await upsertSession(s);
    storageSet(MIGRATION_KEY, true);
  }

  /* ② 每次启动拉取：其他设备产生的会话/互动 → 本地缓存（本地已有的不覆盖） */
  try {
    const rows = await listRows("build_sessions", `ownerId=${q(currentOwnerId())}`, "-updated");
    const remote = parseRows(buildSessionSchema, rows);
    if (remote.length) {
      const index = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
      const known = new Set(index.map((s) => s.modelId));
      const fresh = remote.filter((s) => !known.has(s.modelId));
      for (const s of fresh) storageSet(buildConfig.sessionStoragePrefix + s.modelId, s);
      if (fresh.length) {
        storageSet(buildConfig.indexStorageKey, [...index, ...fresh].slice(0, 20));
      }
    }
  } catch { /* 拉取失败不影响本地数据 */ }
}

/* ---------- 包内导出（域文件消费；不进 index.ts 公开面） ---------- */

export { delay, mockReturn, mockClone, result };
export type { Row };
export { q, withId, mergeById, rk, listRows, rowByLegacyId, derivePhotoUrl, derivePhotoList, deriveAvatarCover, uploadPhoto, uploadPhotoMulti, applyPhotoEdit };
export type { PhotoEdit };
export { mapUserRow, overlayAuthors, EMPTY_STATS };
export { serializeOwnedModel, serializeVirtual, serializeSet, serializePost, serializeNewPost, serializeDraftPost, serializeComment };
