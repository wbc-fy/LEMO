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
import { readTagKey } from "./siteTags";
import { noteArtIds } from "./noteCovers";
import type { CabinetStatus } from "./types";

/** PB 空字符串 / null → undefined（前端为可选字段） */
const textOpt = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().optional());
const numOpt = z.preprocess((v) => (v == null ? undefined : v), z.number().optional());
const boolOpt = z.preprocess((v) => (v == null ? undefined : v), z.boolean().optional());
/**
 * PB json 字段未设置时为 null → undefined。
 * ⚠️ optional 必须包在 preprocess **内层**（zod v4 实证坑）：调用点的 `.optional()` 在
 * 外层只对"原始输入 undefined"短路，null 会先进 preprocess 变成 undefined 再交给内层
 * schema——内层非 optional 时直接拒收（"expected array, received undefined"），整行
 * safeParse 失败被 parseRows 静默丢弃。先例：serializePost 恒写 linkedSetIds:null →
 * 全部远程帖子行解析失败 → 帖子详情页 404、远程帖从未进列表（被本地优先合并掩盖）。
 */
const json = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v == null ? undefined : v), s.optional());

/* 批次3④：远程契约刻意不含 CoverStyle.url —— 图片唯一真相源是 photo 文件字段，
   url 由读取端 files.getURL 派生回填（zod strip 掉列内残留 url 正是期望行为，
   防服务器地址变化后的陈旧死链入库）。本地 localStorage 副本不经此边界，直接携带 url。
   批次13④：photo 键**透传**（选中封面 filename 是用户选择、持久化在 cover json 列，
   与派生 url 语义相反——serializeOwnedModel 只剥 url 不剥 photo）。 */
export const coverSchema = z.object({
  noteArt: z.enum(noteArtIds).optional().catch(undefined),
  gradient: z.tuple([z.string(), z.string()]),
  emoji: z.string().optional(),
  photo: z.string().optional(),
  focus: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]).optional().catch(undefined),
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
  isPublic: z.boolean().optional(),
  reviewKey: textOpt,
  productLine: textOpt,
  marketPartIds: json(z.array(z.string().max(128)).max(20)).catch(undefined),
  kitId: textOpt,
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
  /** 公开制作说明（指南 11）：不隐藏、公开页展示；与私密 note/buildLog 分离 */
  craftNote: textOpt,
  buildLog: json(z.array(z.string())).optional(),
});

export const virtualCollectibleSchema = z.object({
  isPublic: z.boolean().optional(),
  reviewKey: textOpt,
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
  isPublic: z.boolean().default(false),
  reviewKey: textOpt,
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
  targetType: textOpt,
  /** 批次4：接收者 ID（服务端钩子写入；list 规则据此隔离，前端只读展示） */
  ownerId: textOpt,
  /** 批次5③：触发者 ID（聚合键 ownerId+kind+actorId+postId 的组成部分；
   *  存量批次4 行为空串 → undefined。前端只读，不据此做任何权限判断） */
  actorId: textOpt,
});

/* ---------- 官方机构 / 广场广告位（批次5①：CMS 种子迁入，orgs/ad_slots 集合） ---------- */

/**
 * orgs 集合行 → Organization。读规则公开（官方内容匿名可看）；写仅超管，
 * 前端零写入。legacyId=mock id（org1..org5）经 withId 映射 → 与 mockOrgs
 * 同 id，mergeById 远程优先、mock 垫底（离线回落）。
 */
export const orgSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  kind: z.enum(["brand", "shop", "studio", "event"]),
  verified: z.boolean().default(false),
  intro: z.string().default(""),
  cover: coverDef,
  announcements: json(z.array(z.object({ title: z.string(), date: z.string() }))).optional(),
  claimStatus: z.enum(["none", "pending", "claimed", "rejected"]).optional().catch("none"),
  claimedBy: textOpt,
});

/**
 * ad_slots 集合行 → AdSlot。label 空串/未知值回落 "广告"（catch：单行 label
 * 配置错误不该丢整个广告位——展示侧兜底永远比拒收温和）。
 */
export const adSlotSchema = z.object({
  id: z.string(),
  title: z.string(),
  brand: z.string().default(""),
  cover: coverDef,
  label: z.enum(["广告", "赞助"]).catch("广告"),
});

/* ---------- 改件索引（M0：kits/mod_parts/shops 集合，迁移 1793600000） ---------- */

/**
 * kits 集合行 → Kit。读公开、前端零写入。无本地副本参与合并 → 枚举外脏行
 * 整行丢弃（reports 同款教义，不用 .catch）。
 */
export const kitSchema = z.object({
  machineCode: textOpt,
  productNo: textOpt,
  version: textOpt,
  englishName: textOpt,
  aliases: textOpt,
  jan: textOpt,
  releaseDate: textOpt,
  priceJpy: textOpt,
  sourceUrl: textOpt,
  manualUrl: textOpt,
  productType: textOpt,
  extraBarcodes: textOpt,
  pddGoodsId: textOpt,
  photos: z.array(z.object({ filename:z.string(), url:z.string(), urlLg:z.string(), urlFull:z.string() })).optional(),
  photoCredit: textOpt,
  photoSourceUrl: textOpt,
  janUrl: textOpt,
  imageUrl: textOpt,
  id: z.string(),
  name: z.string(),
  brand: textOpt,
  // PB 未设置单选值时返回空串，未分级的成品仍是有效商品。
  grade: z.enum(["", "HG", "MG", "RG", "PG", "MGEX", "other"]).optional().transform(v => v || undefined),
  scale: textOpt,
  intro: textOpt,
});

/**
 * mod_parts 行骨架（原始列）。⚠ effectPhotos 文件字段**不入本 schema**——
 * PB 对文件字段回数组（空为 []），textOpt 声明会整行拒收（2026-11-02 本地实证）；
 * postSchema 不列 photo 列同款先例。三档 URL 由读取端 derivePhotoList 从原始行派生。
 * kitIds 同样是读取端富化（mod_part_kits 链接表拼接），故均不在此声明。
 */
/** M1-g 摆位 transform 的 zod 镜像（存储形状真相在 placement.ts 注释与迁移 1794400000） */
export const modPlacementSchema = z.object({
  p: z.array(z.number()).length(3),
  r: z.array(z.number()).length(3),
  s: z.number().finite().positive(),
  standV: z.number().int(),
});

export const modPartRowSchema = z.object({
  id: z.string(),
  authorId: z.string(),
  title: z.string(),
  intro: textOpt,
  category: textOpt,
  glbKey: textOpt,
  shopIds: z.array(z.string()).optional().catch(undefined),
  processedKey: textOpt,
  // 两个枚举都带 .catch 兜到**最保守的那一档**，与 postSchema:365 的 `.catch("published")`
  // 同款理由：将来加枚举值忘了同步这里，不带 catch 的后果是 parseRow 返回 null →
  // 整行**静默消失**（「我的投稿」少一条、目录少一件，界面看着完全正常），
  // 那是最难查的一类故障。兜底方向刻意选保守侧：
  //   license → online（仅在线体验）：未知授权不能被当成最宽松的 original（可下载原始件）；
  //   status  → draft（还没发布）：未知状态不能冒充已上架。
  license: z.enum(["online", "display", "original"]).catch("online"),
  // draft = 设计师自己还没发布（迁移 1793770001 新增；游客恒不可见，靠 listRule 挡）
  status: z.enum(["draft", "published", "hidden", "pending"]).catch("draft"),
  created: textOpt,
  // M1-g 摆位 transform（迁移 1794400000 的 json 列）。形状镜像 placement.ts：
  // p/r 三元数组（r 弧度）+ 等比 s + 支架版本 standV。脏值 .catch(undefined) =
  // 回落"没摆过位"的旧形态，而不是让整行消失（与 license/status 同款保守侧教义）；
  // 数值越界由消费端 clampPlacement 夹住（写规则是本人，REST 能写任何数字）。
  placement: modPlacementSchema.optional().catch(undefined),
  // 展示方式（迁移 1794800000 的 select 列；none=直接展示，其余=虚拟模特）。
  // 缺值/未知枚举一律兜 none，与 license/status 同款保守侧教义：既不整行消失，也不凭空造值。
  displayBody: z.enum(["mech", "human", "vehicle", "none"]).catch("none"),
  // 分件数（迁移 1795200000 的 number 列；钩子回写）。坏值/缺值兜 0 = 卡片不显示分件。
  pieceCount: z.number().catch(0),
  // 并发保存修订号（迁移 1795800000；钩子自增、客户端只读回传）。坏值/缺值兜 0 = 旧行可编辑。
  rev: z.number().catch(0),
  // 点赞/收藏计数（迁移 1797400000 的 number 列；钩子原子增减）。坏值/缺值兜 0 = 不显示数字。
  likeCount: z.number().catch(0),
  favoriteCount: z.number().catch(0),
  commentCount: z.number().optional().catch(undefined),
  // 适配机体自填文本（迁移 1795300000）。空串=未填，消费端回落 kitIds 拼名。
  fitText: textOpt,
  fitScopes: z.array(z.string()).catch([]),
  // 首图取景焦点（迁移 1796300000 的 json 列；[x%,y%] 同 coverSchema.focus）。
  // 坏值/缺值兜 undefined = 居中取景，不整行消失（保守侧教义同 placement）。
  coverFocus: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]).optional().catch(undefined),
  // 单挂商品链接（迁移 1800012000）：缺值/脏值兜空串；立即可点，无复核位（1800012100）。
  buyUrl: textOpt,
  buyLabel: textOpt,
});

/** 预拼装卡片排版开关行镜像（build_models.layout json 列；脏值兜 undefined=全显示） */
export const buildCardLayoutSchema = z.object({
  showSeriesRow: z.boolean().optional(),
  showScaleRow: z.boolean().optional(),
});

/**
 * build_models 展示层行镜像（迁移 1796400001）。photo 文件字段不入 schema
 * （modPartRowSchema 同款先例），url 由读取端 derivePhotoUrl 从原始行派生。
 * 枚举/数字一律 .catch 保守侧（整行静默消失是最难查的故障，modPartRowSchema 教义）。
 */
export const buildModelCmsSchema = z.object({
  modelId: z.string(),
  name: z.string(),
  series: z.string().catch(""),
  category: z.string().catch(""),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).catch(1),
  integrity: z.enum(["verified", "beta"]).catch("beta"),
  estQuickMinutes: z.number().catch(0),
  partsCount: z.number().catch(0),
  stepsCount: z.number().catch(0),
  sourceNote: textOpt,
  cover: coverSchema.catch({ gradient: ["#e6eaf0", "#f2f5f8"] }),
  layout: buildCardLayoutSchema.optional().catch(undefined),
});

/** 上传票据请求体（M1-c `/api/mod-parts/upload-ticket` 的 HTTP 边界校验）。
 *  **刻意不收 uid / key / contentType**：申请人身份由服务端拿 Bearer token 向 PocketBase
 *  验真后得出，对象键与 Content-Type 由服务端定值——客户端能影响的只有"文件名像不像
 *  .glb"和"声称多大"，而这两项一个决定签发、一个决定拒绝，没有第三条通道。
 *  体积上限是业务规则不是形状，留在路由里比 config（两处同步纪律同 uploadConfig）。 */
export const uploadTicketSchema = z.object({
  fileName: z.string().min(1).max(200),
  size: z.number().int().positive(),
  partId: z.string().regex(/^[a-z0-9]{15}$/).optional(),
});

/** shops 集合行 → DesignerShop */
export const shopSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  platform: z.enum(["xianyu", "taobao", "wechat", "other"]),
  url: z.string(),
  label: textOpt,
  // B6 失效标记：缺值/脏值兜 active（旧行无列时不停用真店铺）
  status: z.enum(["active", "disabled"]).catch("active"),
  // R-14 复核位（迁移 1798800000）：缺值/脏值兜 false 会**放行未复核外链**，
  // 故默认值取「待复核」——与失败关闭教义一致（真已复核行 PB 显式返回 false）。
  needsReview: z.boolean().catch(true),
});

/* ---------- 关注关系（批次4，纯服务端实体） ---------- */

/**
 * follows 集合行。⚠️ 全站唯一无 legacyId 的集合（无离线/mock 对应，
 * 见迁移 1792441600 注释）→ 读取端不经 withId，直接用 PB 行 id。
 * created/updated 为 autodate 字符串，前端排序用 -created，无需解析。
 */
export const followSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  targetId: z.string(),
});

/* ---------- 内容举报（批次6③，纯服务端实体） ---------- */

/**
 * reports 集合行 → ReportRecord。与 follows 同款"无 legacyId 豁免"（无离线/mock
 * 对应物）→ 读取不经 withId，直接用 PB 行 id。枚举白名单与迁移 1792528005 的
 * select values 一致；status 由超管在 /_/ 后台流转，前端只读展示。
 * created 为 autodate 字符串（-created 排序、timeAgo 展示），解析失败容忍缺省。
 */
export const reportSchema = z.object({
  id: z.string(),
  // 批次12：+message（私信举报，迁移 1792960002 select values 同步；无 .catch——
  // 枚举外脏行本就该整行丢弃，down 迁移留痕同款教义）
  targetKind: z.enum(["post", "comment", "message"]),
  targetId: z.string(),
  postId: z.string(), // message 举报 = ""（required 已放宽，空串合法）
  reason: z.enum(["porn", "abuse", "ad", "fraud", "infringe", "political", "other"]),
  detail: textOpt,
  reporterId: z.string(),
  status: z.enum(["pending", "resolved", "rejected"]),
  created: textOpt,
  // B6：举报者可见结论 + 处置人/时间（内部证据在 report_audit 表，不进本 schema）
  resultNote: textOpt,
  handlerId: textOpt,
  resolvedAt: textOpt,
});

/* ---------- 私信与拉黑（批次12，纯服务端实体） ---------- */

/**
 * private_messages 集合行 → PrivateMessageRow。无 legacyId（第三处豁免）→ 不经 withId；
 * bool 列 PB 恒回 false/true 无缺省（探针实证），不做宽容归一——坏行整行丢弃。
 * realtime 订阅与 getList 读取共用本 schema（宽订阅窄判断的行校验层）。
 */
export const privateMessageRowSchema = z.object({
  id: z.string(),
  senderId: z.string(),
  recipientId: z.string(),
  text: z.string(),
  read: z.boolean(),
  deletedForSender: z.boolean(),
  deletedForRecipient: z.boolean(),
  created: z.string(),
});

/** user_blocks 集合行骨架（被拉黑者资料富化在 messages.getMyBlocks 侧 in-filter 批查） */
export const blockSchema = z.object({
  id: z.string(),
  blockerId: z.string(),
  blockedId: z.string(),
  created: textOpt,
});

/* ---------- 运营后台（批次7：敏感词库 / 全站公告，纯服务端实体） ---------- */

/**
 * sensitive_words 集合行 → SensitiveWord。无 legacyId（纯服务端，同 reports/follows）→
 *   直接用 PB 行 id。category 6 类白名单与迁移 1792528006 一致（⊂ 举报 reason，不含 infringe）。
 *   moderation.pb.js 经 $app 直读本集合拦截发帖，前端仅管理员读写（规则 @request.auth.isAdmin）。
 */
export const sensitiveWordSchema = z.object({
  id: z.string(),
  word: z.string(),
  category: z.enum(["porn", "abuse", "ad", "fraud", "political", "other"]),
  created: textOpt,
});

/**
 * announcements 集合行 → Announcement。无 legacyId（纯服务端）→ 直接用 PB 行 id。
 *   list/view 公开（首页 RSC 匿名读最新 pinned）；create/update/delete 仅管理员。
 *   body 选填纯文本；pinned 缺失兜底 false；created/updated autodate 字符串排序用。
 */
export const announcementSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: textOpt,
  pinned: z.boolean().default(false),
  created: textOpt,
  updated: textOpt,
});

/* ---------- 用户发布的帖子 ---------- */

export const postCommentSchema = z.object({
  id: z.string(),
  authorName: z.string(),
  text: z.string(),
  time: z.string(),
  // 批次3：内嵌评论也可能带作者身份（向前兼容），旧 mock 内容无此二字段
  authorId: textOpt,
  authorAvatar: json(coverSchema).optional(),
  // 2026-12-03 评论地域：前端先行字段（集合尚无此列，缺省为空不渲染）
  location: textOpt,
});

/**
 * 独立评论集合（comments）行 → PostComment。批次3 评论解禁：每条评论一行，
 * 按 postId 查询、按 authorId 隔离改删（服务端规则 authorId=@request.auth.id）。
 * 与内嵌 postCommentSchema 的区别：postId/authorId 为必有（集合行天然带归属）。
 */
export const commentSchema = z.object({
  id: z.string(),
  postId: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorAvatar: json(coverSchema).optional(),
  text: z.string(),
  time: z.string(),
  // 批次9 楼层化三件（迁移 1792700800）：缺省/空串 = 顶层楼层/无回复目标/名字不链
  //（textOpt 直读容错：迁移前的存量行与内嵌 mock 评论无这三列也不丢行）
  parentId: textOpt,
  replyToHandle: textOpt,
  authorHandle: textOpt,
  // 迁移 1797100000：评论目标类型（缺省/旧行 = post；改件作品评论 = mod_part）
  targetType: textOpt,
  // 2026-12-03 评论 IP 地域：前端先行字段（comments 暂无此列，缺省为空不渲染；
  // 后端接线时服务端写入，客户端不回传）
  location: textOpt,
});

export const postSchema = z.object({
  siteTags: z.array(z.string()).optional(),
  kitId: textOpt,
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
  // 批次9：回复数服务端权威列（迁移 1792700801）；作者 handle 为读取端富化字段
  //（不入库，getPostById 单查 users 行回填——schema 收录只为直读容错缺省）
  repliesCount: z.number().default(0),
  authorHandle: textOpt,
  // 批次11：管理员置顶/加精（迁移 1792873600；moderation 守卫，缺省 false 直读容错）
  pinned: boolOpt,
  essence: boolOpt,
  // 生命周期（迁移 1793132800）：status 缺省/异常一律按 published 兜底——本机副本与
  // mock 内容没有这一列。用 .catch 而非 preprocess + .optional 组合（LESSONS §3.4：
  // 那组合会让整行静默丢弃，帖子会凭空从列表里消失）
  status: z.enum(["published", "removed", "draft", "pending"]).catch("published"),
  removedAt: textOpt,
  modNote: textOpt,
  // 2026-12-03 收藏数（前端先行字段）：posts 暂无此列，缺省 undefined；底栏据此决定
  // 是否显示数字。后端落地时须是原子计数列（CLAUDE.md 红线 11），不吃客户端回写。
  favorites: z.number().optional(),
}).overwrite(post => {
  const siteTags = post.tags.filter(tag => readTagKey(tag));
  if (!siteTags.length) return post;
  const typed = new Set(siteTags);
  return { ...post, siteTags: [...typed], tags: post.tags.filter(tag => !typed.has(tag)) };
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
