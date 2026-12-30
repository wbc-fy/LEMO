/**
 * ============================================================
 * 乐模 LEMO —— 全局数据类型定义
 * 依据：《产品功能规划 V1.0》§08 数据关系与系统约束
 * 核心对象：User / Organization / OwnedModel / Collection(收藏集) /
 *           Post / BuildModel / Runner / Part / Gate(水口) /
 *           AssemblyStep / BuildSession / Achievement / VirtualCollectible
 *
 * 后端对接说明：
 *   本文件是前端唯一的数据契约。后端接口就绪后，可直接以此文件
 *   为准约定 JSON 结构（或由 OpenAPI 自动生成替换），调用方无需改动。
 * ============================================================
 */

/* ---------- 通用 ---------- */

/**
 * 封面占位样式。
 * 首版不依赖外部图片服务：用「渐变色 + emoji」渲染封面，
 * 保证弱网/离线环境下不破图（规范 §04.2 离线/弱网要求）。
 * 接入真实图片后，可在此基础上增加 url 字段并优先展示。
 */
export interface CoverStyle {
  /** 发布笔记的可选插画标识，图片路径由站内白名单派生。 */
  noteArt?: import("./noteCovers").NoteArtId;
  /** 渐变起止色 [起, 止] */
  gradient: [string, string];
  /** 封面中心图形语义键（历史原因字段名叫 emoji，值仍是 emoji 字符）。
   *  2026-10-24 起渲染层按它查自绘线描图形（见 components/ui/coverArt.tsx），
   *  数据与序列化一概不变 —— 改名要动迁移与全部本机副本，收益为零。 */
  emoji?: string;
  /** 批次3④：真实照片绝对地址（由 PB photo 文件字段 files.getURL 派生）。
   *  Cover 优先渲染 <img>，加载失败回落渐变+emoji 占位（规范 §04.2 不破图）。
   *  注意：远程 cover json 列不存本字段（图片唯一真相源 = photo 文件字段），
   *  读取时由 getOwnedModels 派生回填；localStorage 本地副本则直接携带。
   *  批次13③：列表/卡片消费点为 640x0 缩略档位（迁移 1793046400），
   *  「查看原图」走 Lightbox 的原图 url（Post.photoFull / ModelPhoto.urlFull）。 */
  url?: string;
  /** 批次13④：多图展柜的**选中封面图 filename**（持久化在 cover json 列——与 url
   *  相反，本字段入库：它是用户选择，不是派生地址）。读取端派生规则：命中 photo
   *  文件字段数组 → 该图 640x0 url 回填 cover.url；未命中/缺省 → photos[0]；
   *  都无 → 不设 url 落回预设渐变。serializeOwnedModel 只剥 url 不剥 photo。 */
  photo?: string;
  /** 作品封面裁切焦点，横纵百分比；旧作品默认居中。 */
  focus?: [number, number];
}

/**
 * 批次13④：藏品多图派生形状（读取端从 row.photo string[] 派生，不入库——
 * CoverStyle.url 同款教义）。三档 url（迁移 1793046400 thumbs=["640x0","1080x0"]，
 * Wx0=定宽等比 P-I1b 实证）：url=640x0 列表小图 / urlLg=1080x0 详情大图 /
 * urlFull=原图直链（灯箱「查看原图」）。
 */
export interface ModelPhoto {
  /** PB 存储文件名（photo- 删除标记与 cover.photo 选中键都用它） */
  filename: string;
  url: string;
  urlLg: string;
  urlFull: string;
}

/** 数据精度标识：未核实的数据不能标成"精确"（规范 §06.4 数据置信度） */
export type DataIntegrity = "verified" | "beta";

/* ---------- 用户与组织 ---------- */

/** 性别三值（批次10；与 users.gender SelectField values 一致——迁移 1792787200。
 *  PB select 无默认值机制：存量行/未设置为空串，mapUserRow 一律归一化为「保密」 */
export type UserGender = "保密" | "男" | "女";

export interface User {
  platformSample?: boolean;
  id: string;
  /** 公开主页地址句柄：/u/[handle]（批次10 D4：注册后不可改，guard 回滚集保护） */
  handle: string;
  name: string;
  avatar: CoverStyle;
  /** 主页封面图直链（迁移 1797600000；空 = 无封面，页面按纯白头部渲染，指南 09） */
  coverUrl?: string;
  bio?: string;
  /** 性别（批次10 资料编辑；缺省 = 保密） */
  gender?: UserGender;
  /** 地区（批次10，自由文本 ≤30 字；资料头「男 · 北京」式展示） */
  region?: string;
  /** 邮箱是否已验证（PB verified 本义，批次6①注册门槛；⚠️ 不再用于认证徽章） */
  verified?: boolean;
  /** 官方认证身份（认证=身份核验，不代表质量担保；超管人工核验，批次6①与邮箱验证解耦） */
  official?: boolean;
  /** 运营管理员标记（批次7）：/admin 中文运营后台准入身份。仅超管/setup/现有管理员可授予，
   *  guard.pb.js 拦普通用户自提。users viewRule="" 公开 → 该字段任意读可见（非 email 受保护字段）。 */
  isAdmin?: boolean;
  /** 是否封禁中（批次7，管理员施加）：authRule 据此拒登录；到期（bannedUntil<now）自动放行 */
  isBanned?: boolean;
  /** 解封时刻（ISO 字符串；永久封禁 = 远未来哨兵）。未封禁时为空 */
  bannedUntil?: string;
  stats: {
    collections: number;  // 实体藏品数
    virtual: number;      // 虚拟收藏数（与实体严格区分，不合并计算）
    sets: number;         // 收藏集数
    posts: number;        // 帖子数
    following: number;    // 关注数（个人主页展示，向小红书看齐）
    followers: number;    // 关注者数
  };
}

/** 官方身份类型（规范 §05.3：厂商/店铺/工作室/活动机构统一进入官方分区） */
export type OrgKind = "brand" | "shop" | "studio" | "event";

export interface Organization {
  id: string;
  /** 官方主页地址：/official/[slug] */
  slug: string;
  name: string;
  kind: OrgKind;
  /** 是否已通过人工身份核验 */
  verified: boolean;
  intro: string;
  cover: CoverStyle;
  /** 新品发布 / 公告 */
  announcements?: { title: string; date: string }[];
  /** B6 人工认领：none/pending/claimed/rejected + 认领人 users.id */
  claimStatus?: "none" | "pending" | "claimed" | "rejected";
  claimedBy?: string;
}

/* ---------- 改件索引（M0，PLAN v2 §5；schema 真相源=迁移 1793600000） ---------- */

/** 机体等级（select 枚举，与迁移 kits.grade values 两处同步） */
export type KitGrade = "HG" | "MG" | "RG" | "PG" | "MGEX" | "other";

/** 机体型号：只存事实字段，零 3D 文件（IP 干净落点，PLAN §2-12） */
export interface Kit {
  localizedName?: string;
  machineCode?: string;
  productNo?: string;
  version?: string;
  englishName?: string;
  aliases?: string;
  jan?: string;
  releaseDate?: string;
  priceJpy?: string;
  sourceUrl?: string;
  manualUrl?: string;
  productType?: string;
  extraBarcodes?: string;
  pddGoodsId?: string;
  photos?: ModelPhoto[];
  photoCredit?: string;
  photoSourceUrl?: string;
  janUrl?: string;
  imageUrl?: string;
  id: string;
  name: string;
  brand?: string;
  grade?: KitGrade;
  scale?: string;
  intro?: string;
}

/** 授权三档（D1 默认 online；文案见 config.modPartLicenseMeta） */
export type ModPartLicense = "online" | "display" | "original";

/** M1-g 摆位 transform（与 schemas.modPlacementSchema / placement.ts 三处同形状） */
export interface ModPlacement {
  p: number[];
  r: number[];
  s: number;
  standV: number;
}

/** 展示方式（2026-11-13 设、11-15 取消后又恢复为可选虚拟模特）：none=直接展示单纯看件；
 *  mech/human/vehicle=虚拟模特（方块积木感参照）。select 列 1794800000。 */
export type ModDisplayBody = "mech" | "human" | "vehicle" | "none";

export interface ModPart {
  id: string;
  /** 设计师 users.id（设计师=users 行+official 标志，不建 designers 集合） */
  authorId: string;
  title: string;
  intro?: string;
  /** 改件门类（11-03 王睿令：与型号共用品类轴 高达/机甲、机娘…原创；空=未标，只进「全部」） */
  category?: string;
  license: ModPartLicense;
  usageGrant?: string;
  rightsPaused?: boolean;
  rightsReview?: string;
  /** 适配机体（mod_part_kits 链接表读取端拼接，§2-12；旧数据兼容轨） */
  kitIds: string[];
  /** 厂商限定的产品线或样式，与单款取并集 */
  fitScopes?: string[];
  /** 作品选择的购买渠道，空数组表示不展示店铺。 */
  shopIds?: string[];
  /** 单挂商品链接（迁移 1800012000）：https，作品页优先展示；空=不显示 */
  buyUrl?: string;
  /** 商品链接说明（选填，如「淘宝现货」） */
  buyLabel?: string;
  /** 适配机体自填文本（迁移 1795300000；设计师上传时自由填写，、分隔；
   *  消费端优先它，空才回落 kitIds 拼名） */
  fitText?: string;
  /** 效果图三档（读取端由 effectPhotos 文件字段派生 ModelPhoto，数据面/消费面教义同
   *  posts.photo；灯箱只吃 urlFull——"灯箱是唯一原图出口"纪律） */
  effectPhotos: ModelPhoto[];
  /** OSS 对象键（M1 上传管线填；不进 pb_data） */
  glbKey?: string;
  /** 加工产物键（worker 回写；STL 直播件恒空 = 无加工档） */
  processedKey?: string;
  /** 模型分件数（迁移 1795200000；钩子从 upload_jobs.pieces 复制；0=未知，卡片仅 >0 显示） */
  pieceCount?: number;
  /** 并发保存修订号（迁移 1795800000；钩子自增，续编回传做条件更新） */
  rev?: number;
  /** M1-g 摆位 transform（迁移 1794400000 的 json 列；空 = 没摆过位，播放端走无支架自取景）。
   *  p 位移 / r 旋转（弧度）/ s 等比缩放，单位 = 支架单位（placement.ts）；
   *  standV = 写入时的支架几何版本，支架换代后旧摆位靠它区分 */
  placement?: ModPlacement;
  /** 展示方式（迁移 1794800000 的 select 列；none/空=直接展示，其余=虚拟模特参照） */
  displayBody?: ModDisplayBody | "";
  /** 发布态（迁移 1793770001）：draft=设计师本人可见的草稿；hidden=运营下架。
   *  游客侧 list 规则只放 published，前端常规路径恒见 published */
  status?: "draft" | "published" | "hidden" | "pending";
  /** 点赞/收藏计数（迁移 1797400000；钩子原子增减，公开可读） */
  likeCount?: number;
  favoriteCount?: number;
  commentCount?: number;
  /** 首图取景焦点 [x%,y%]（迁移 1796300000；空=居中；Cover objectPosition 消费） */
  coverFocus?: [number, number];
  created?: string;
  /** 读取端富化（不入库）：设计师展示名/handle/认证位/头像 */
  authorName?: string;
  authorHandle?: string;
  platformSample?: boolean;
  authorOfficial?: boolean;
  authorAvatar?: CoverStyle;
}

/** 店铺平台（select 枚举，与迁移 shops.platform values 两处同步） */
export type ShopPlatform = "xianyu" | "taobao" | "wechat" | "other";

/** 设计师店铺外链（§2-2 跳转索引；点击计数在 M1 看板批） */
export interface DesignerShop {
  id: string;
  ownerId: string;
  platform: ShopPlatform;
  url: string;
  label?: string;
  /** B6 失效标记：disabled 停用后消费端不渲染，作品详情仍可访问 */
  status?: "active" | "disabled";
  /** R-14 复核位（迁移 1798800000）：url 被改过且运营未复核 → 消费端不渲染可点击外链 */
  needsReview?: boolean;
}

/* ---------- 论坛与广场 ---------- */

/** 帖子形态：图文帖 / 纯文字帖（规范 §05.1） */
export type PostKind = "gallery" | "text";

export interface PostComment {
  id: string;
  authorName: string;
  text: string;
  time: string;
  /** 批次3：独立 comments 集合的评论带作者 ID（权限隔离键）与头像；
   *  旧的内嵌 post.comments（mock 内容）无这两个字段，故为可选。 */
  authorId?: string;
  authorAvatar?: CoverStyle;
  /** 批次9 楼层化：父楼层的 legacyId（缺省/空串 = 顶层楼层；楼中楼保持一层扁平） */
  parentId?: string;
  /** 批次9：楼中楼内被回复者 handle（「回复 @x：」前缀；与楼层作者相同时 UI 省略） */
  replyToHandle?: string;
  /** 批次9：评论作者 handle 快照（作者名链 /u/[handle]；空 = 名字不链） */
  authorHandle?: string;
  platformSample?: boolean;
  /** 批次9：PB 行 id 影子字段（不入库）——realtime delete 广播的移除键：
   *  前端列表按 legacyId(=id) 匹配，广播行 id 是 PB 行 id，两键并存才能精确移除 */
  rowId?: string;
  /** 迁移 1797100000：评论目标类型（缺省/空 = 帖子；mod_part = 改件作品） */
  targetType?: string;
  /** 2026-12-03 小红书评论区排版：IP 地域（如「江苏」）。
   *  前端先行字段：comments 集合尚无此列，远程行缺省为空就不渲染；本地演示行可带值。
   *  后端落地时由服务端按请求 IP 归属地写入（禁止客户端自填），见 TODO「评论区续作」。 */
  location?: string;
}

/**
 * 帖子生命周期状态（迁移 1793132800）。
 * - `published` 公开——**唯一进公开列表的状态**；
 * - `removed`   管理员移入回收站，`removedAt` 起算 30 天后由 lifecycle.pb.js 的 cron 硬删；
 * - `draft`     管理员退回给作者，落在 /me/drafts，可改可重新发布；
 * - `pending`   作者重新发布后的待审态，管理员放行才回 published。
 * 状态只能由管理员改写，唯一例外是作者把自己的 `draft` 提交为 `pending`
 * （moderation.pb.js R6 回滚块守卫；越权 PATCH 一律还原原值）。
 */
export type PostStatus = "published" | "removed" | "draft" | "pending";

/**
 * 帖子。
 * 广场与论坛共用同一帖子 ID / 点赞 / 评论数据（规范 §08.1 双渠道分发，
 * 广场只是精选展示层，不重复创建独立内容）。
 */
export interface Post {
  kitId?: string;
  siteTags?: string[];
  id: string;
  /** 所属板块（见 config.forumBoards） */
  board: string;
  kind: PostKind;
  title: string;
  authorId: string;
  authorName: string;
  authorAvatar: CoverStyle;
  time: string;
  /** 最近回复时间（用于"最新回复"排序） */
  lastReplyTime: string;
  likes: number;
  views: number;
  excerpt?: string;
  covers: CoverStyle[];
  tags: string[];
  comments: PostComment[];
  /** 是否为商业广告帖：仅广场可出现，必须带"广告/赞助"标识（规范 §08.2） */
  isAd?: boolean;
  adLabel?: "广告" | "赞助";
  /** 关联的可预拼装型号（打通「浏览→发现模型→预拼装」行动闭环） */
  linkedModelId?: string;
  /** 关联的收藏集（帖子可关联藏品或收藏集，规划 §08） */
  linkedSetIds?: string[];
  /** 是否被广场精选 */
  featured?: boolean;
  /** 批次9：真实回复数（comments 集合行数含楼中楼；服务端钩子权威 +
   *  迁移 1792700801 存量回填；缺省 0 直读容错。serializePost 白名单不含本字段 →
   *  编辑回写结构性免疫陈旧覆盖，无需进 savePost 剥离清单） */
  repliesCount?: number;
  /** 批次9：帖子作者 handle（getPostById 远程命中后单查 users 行富化；
   *  不入库，同 avatar.url 的读取端派生教义） */
  authorHandle?: string;
  platformSample?: boolean;
  /** 批次11：管理员置顶（迁移 1792873600；服务端排序 `-pinned,...` 恒排最前。
   *  serializePost 白名单不含本字段 → 编辑回写结构性免疫陈旧覆盖（repliesCount 同款），
   *  直造/直改由 moderation posts 分支压制/回滚，缺省 false 直读容错） */
  pinned?: boolean;
  /** 批次11：管理员加精（[精] 徽章，纯展示标记不参与排序；守卫同 pinned） */
  essence?: boolean;
  /** 批次13③：photo 文件字段的**原图**直链（读取端派生不入库，serializePost
   *  白名单不含 → 编辑回写结构性免疫）。covers[0].url 是 640x0 缩略档（列表/详情
   *  统一），本字段只给灯箱「查看原图」消费；无照片时缺省。
   *  ⚠️ 批次14 帖子多图后语义收窄为**选中封面那一张**的原图（整帖图集见 photos，
   *  灯箱左右切换消费 photos[].urlFull；本字段保留给单点消费方零改动回落）。 */
  photoFull?: string;
  /** 批次14：photo 文件字段的 **1080x0 详情档**直链（读取端派生不入库，photoFull 同款
   *  教义）。详情页单图大图消费（640x0 大屏偏糊是「看不全」主诉的伴生抱怨）；
   *  列表/卡片仍吃 covers[0].url 的 640x0。无照片时缺省。多图时指向选中封面那一张。 */
  photoLg?: string;
  /** 批次14（帖子多图，迁移 1793400000 posts.photo maxSelect=9）：整帖图集。
   *  读取端从 row.photo 数组派生三档（ModelPhoto，与藏品多图同构，**不入库**——
   *  serializePost 白名单不含 → 编辑回写结构性免疫）。
   *  封面选择持久化在 `covers[0].photo`（filename=用户意图，入库；url 一律派生），
   *  派生规则与 owned_models 的 withPhotos 逐字一致：选中键命中 → 该图 640x0 回填
   *  covers[0].url；未命中/缺省 → photos[0]；图集为空 → 不设 url，落回预设渐变。 */
  photos?: ModelPhoto[];
  /** 生命周期状态（迁移 1793132800）。**刻意可选**：本机副本与 mock 内容没有这一列，
   *  读取端按 published 兜底（schemas.ts postSchema `.catch("published")`）。
   *  serializePost 白名单不含 → 编辑回写结构性免疫（pinned/essence 同款教义）。 */
  status?: PostStatus;
  /** 移入回收站的时刻（仅 status="removed" 有值）；30 天到期清理的起算点 */
  removedAt?: string;
  /** 管理员处置原因（退回 / 移入回收站必填）；草稿箱与通知正文都引用它 */
  modNote?: string;
  /** 2026-12-03 小红书底栏排版：收藏数（「★ 12」里的数字）。
   *  前端先行字段：posts 集合暂无此列，缺省 0 时不显示数字；读取端直读容错。
   *  后端落地需原子计数列 + 收藏钩子自增/自减，见 TODO「评论区续作」。 */
  favorites?: number;
}

/**
 * 发帖自动草稿的**本机快照**（批次14：用户口述「遇到不明原因退出，自动存到草稿箱里」）。
 * 只保文字与本表单可编辑字段——**刻意不存图片**：File 进不了 localStorage，九张 dataURL
 * 会顶穿 ~5MB 配额（写失败等于没存，比丢图更糟），所以恢复时如实告诉用户重选图片。
 * `legacyId` 是本机生成的稳定 id：服务器草稿行按它 upsert（重复保存不会建重复行）；
 * `serverDraft=true` 表示服务器上确有这一行——换设备/清缓存也找得回，且草稿箱里看得见。
 */
export interface PostDraftSnapshot {
  kitId?: string;
  siteTags?: string[];
  legacyId: string;
  title: string;
  /** 正文（表单 content，落库为 excerpt） */
  content: string;
  /** 发布目标：发现（广场）或论坛板块名 */
  dest: string;
  /** 分类 chip key（config.postCategories；"" = 不分类） */
  category: string;
  /** 预设封面索引（图片不进草稿，封面只能保预设渐变） */
  coverIdx: number;
  /** 最后一次写入时刻（ISO，仅用于展示"多久以前存的"） */
  savedAt: string;
  /** 是否已在服务器落成草稿行（status=draft，只有作者读得到） */
  serverDraft: boolean;
}

/** 广场精选收藏集横幅 / 新品推广位使用的通用推荐项 */
export interface AdSlot {
  id: string;
  title: string;
  brand: string;
  cover: CoverStyle;
  label: "广告" | "赞助";
}

/* ---------- 消息通知（小红书式互动消息） ---------- */

/** 消息类型：赞 / 收藏 / 关注 / 评论 / 系统 */
export type NotificationKind = "like" | "favorite" | "follow" | "comment" | "system";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** 触发消息的用户（系统消息可为空） */
  actorName?: string;
  actorAvatar?: CoverStyle;
  /** 消息正文（如"赞了你的笔记"） */
  text: string;
  time: string;
  /** 关联帖子的 legacyId 或改件记录 id（点击跳转详情）。 */
  postId?: string;
  /** 旧通知未写类型，沿用帖子链接。 */
  targetType?: string;
  /** 批次4：接收者用户 ID（服务端钩子写入，list 规则据此隔离；mock 内容无此字段） */
  ownerId?: string;
  /** 批次5③：触发者用户 ID（服务端聚合键组成部分，前端只读；mock/存量行为空） */
  actorId?: string;
}

/* ---------- 内容举报（批次6③，reports 集合） ---------- */

/** 举报目标类型：帖子 / 评论 / 私信（批次12 扩 message，用户拍板 Q3 v1 接通举报全链）。
 *  白名单三处同步：本联合类型 / schemas.reportSchema / 迁移 1792960002 select values。 */
export type ReportTargetKind = "post" | "comment" | "message";

/**
 * 举报原因枚举——白名单三处同步：本联合类型 / schemas.reportSchema /
 * 迁移 1792528005 reports.reason select values（改选项 = 三处 + 追加新迁移）。
 * 中文文案在 config.reportReasons 单一来源。
 */
export type ReportReason = "porn" | "abuse" | "ad" | "fraud" | "infringe" | "political" | "other";

/** 处置状态：pending 待处理（创建即此态）→ resolved 已处置 / rejected 不成立；仅超管可改 */
export type ReportStatus = "pending" | "resolved" | "rejected";

/**
 * reports 集合行（纯服务端实体，无 legacyId——follows 先例的第二处豁免）。
 * ⚠️ targetId/postId 语义分支（批次12）：
 *   - post 举报：targetId=postId=帖子 legacyId；
 *   - comment 举报：targetId=评论行 legacyId、postId=父帖 legacyId 或改件记录 id；
 *   - message 举报：targetId=private_messages 行 id（私信无 legacyId，第三处豁免）、
 *     postId=""（迁移 1792960002 放宽 required；展示层不渲染跳转链接=隐私正确）。
 */
export interface ReportRecord {
  id: string;
  targetKind: ReportTargetKind;
  targetId: string;
  postId: string;
  reason: ReportReason;
  /** 补充说明（选填） */
  detail?: string;
  reporterId: string;
  status: ReportStatus;
  /** autodate 创建时间（ISO 字符串；-created 排序展示用） */
  created?: string;
  /** B6 举报者可见结论（内部证据在 report_audit，不在此） */
  resultNote?: string;
  handlerId?: string;
  /** 展示层从举报类型及现存评论补齐的现场链接。 */
  contextHref?: string;
  resolvedAt?: string;
}

/* ---------- 私信与拉黑（批次12，private_messages / user_blocks 集合） ---------- */

/**
 * private_messages 集合行（纯服务端实体，无 legacyId——第三处豁免：私信无
 * 离线/mock 对应物，PB 行 id 即唯一真相源；读取不经 withId）。
 * 写入即终态不可编辑（无 update 通道）；双方独立隐藏位由 hide 路由翻转。
 */
export interface PrivateMessage {
  id: string;
  senderId: string;
  recipientId: string;
  text: string;
  /** 接收方已读位（只服务红点计数，不向对方展示已读回执——微信语义取舍） */
  read: boolean;
  /** autodate 创建时间（ISO 字符串；排序与 timeAgo 展示依据） */
  created: string;
}

/** realtime 订阅消费的私信全行（含双方隐藏位——「我这侧位=true → 移除」窄判断用） */
export interface PrivateMessageRow extends PrivateMessage {
  deletedForSender: boolean;
  deletedForRecipient: boolean;
}

/**
 * 最近可见消息与未读数由服务端按会话聚合。
 */
export interface ConversationCard {
  peerId: string;
  /** 对端资料（in-filter 批查 users + mapUserRow 实时取名；查无/失败 null，UI 回落 peerId 展示） */
  peer: User | null;
  /** 末条消息文本（卡片截断展示） */
  lastMessage: string;
  /** 末条消息时间（ISO；卡片 timeAgo 与本地重排依据） */
  lastTime: string;
  /** 末条消息 PB 行 id（去重/幂等依据） */
  lastMessageId: string;
  /** 本人收到且未隐藏的全部未读消息数。 */
  unread: number;
}

/** 会话历史，按创建时间与 ID 从新到旧。 */
export interface MessagesPage {
  items: PrivateMessageRow[];
  hasMore: boolean;
}
/** user_blocks 集合行 + 被拉黑者富化（仅本人发起的单向可见；被拉黑方 200-空=反枚举） */
export interface BlockEntry {
  id: string;
  /** 发起拉黑的人（= 当前会话用户；渲染层用它做 owner 校验，防跨会话残留） */
  blockerId: string;
  blockedId: string;
  /** 被拉黑者资料（in-filter 批查；查无/失败 null，UI 回落 id 展示） */
  user: User | null;
  created?: string;
}

/** /api/lemo/admin/message-context 返回（最小字段暴露，messages.pb.js ③ 审计闸门路由） */
export interface MessageContext {
  target: PrivateMessage;
  /** 目标 ±5 条会话窗口（created 升序，目标居中；超窗降级只含目标） */
  context: PrivateMessage[];
  users: {
    sender: { id: string; handle: string; name: string } | null;
    recipient: { id: string; handle: string; name: string } | null;
  };
  report: {
    id: string;
    reason: string;
    detail: string;
    reporterId: string;
    status: string;
    created?: string;
  };
}

/* ---------- 运营后台（批次7：/admin 中文可视化管理） ---------- */

/**
 * 敏感词分类（6 类）—— 是举报 reason 7 类的子集（不含 infringe 侵权抄袭：
 * 侵权是内容归属争议，非"词"能命中，故敏感词库不收）。中文文案复用
 * config.reportReasonLabel（单一来源，不造第二份映射）。白名单三处同步：
 * 本联合类型 / schemas.sensitiveWordSchema / 迁移 1792528006 sensitive_words.category。
 */
export type SensitiveWordCategory = "porn" | "abuse" | "ad" | "fraud" | "political" | "other";

/** sensitive_words 集合行（纯服务端实体，无 legacyId；moderation.pb.js 经 $app 直读拦截发帖） */
export interface SensitiveWord {
  id: string;
  word: string;
  category: SensitiveWordCategory;
  created?: string;
}

/**
 * 全站公告（批次7，announcements 集合）—— 管理员在 /admin 发布，首页弹窗展示
 * 最新一条 pinned=true。⚠️ 与 Organization.announcements（机构级新品公告字段）无关。
 * 纯服务端实体，无 legacyId；正文纯文本（不引富文本）。
 */
export interface Announcement {
  id: string;
  title: string;
  /** 正文（纯文本，选填——可只发标题） */
  body?: string;
  /** 是否置顶（首页弹窗只显最新一条 pinned=true） */
  pinned: boolean;
  created?: string;
  updated?: string;
}

/**
 * 封禁时长选项（批次7，用户管理面板）。前端把选项换算成 bannedUntil 时刻写入：
 * day/week/month = now + 对应时长；forever = 远未来哨兵（2099）。到期由 authRule
 * `bannedUntil < @now` 自动放行（无需 cron）。
 */
export type BanDuration = "day" | "week" | "month" | "forever";

/* ---------- 数字展柜 ---------- */

/**
 * 藏品状态（v0.3.0 四值枚举，收藏展示居首位）：
 *  - display 收藏展示：陈列展示的收藏成品（含未开封盒绘陈列的典藏版）
 *  - reserved 预定中：已预订/预定，尚未到货
 *  - stash 堆积中：已到货入库，未开工或拼装进行中
 *  - done 已完成：拼装完成
 * 兼容：旧五值枚举存量数据按 building(制作中)→stash、sealed(未开封)→display 归一，
 *   入口统一走 schemas.ts normalizeCabinetStatus；远程旧行由 backend/pb_migrations 迁移。
 */
export type CabinetStatus = "display" | "reserved" | "stash" | "done";

/** 实体藏品（同型号多盒：boxes > 1 时可合并显示数量，也可逐件展开） */
export interface OwnedModel {
  isPublic?: boolean;
  reviewKey?: string;
  kitId?: string;
  productLine?: string;
  marketPartIds?: string[];
  /** B5 审查修：打开编辑器时捕获的服务端 updated 基线（读取端派生不入库，
   *  提交时作 expectedUpdatedAt；提交时重读会把别设备的新修改当自己的基线=旧表单覆盖洞） */
  baseUpdated?: string;  id: string;
  ownerId: string;
  modelName: string;
  brand?: string;
  status: CabinetStatus;
  cover: CoverStyle;
  /** 入库时间（ISO 字符串） */
  addedAt: string;
  /** 同型号盒数（批量入库仍为独立记录，这里用于合并显示） */
  boxes: number;
  /** 入手价格（元，选填；用于"按入手价格排序"与详情展示） */
  price?: number;
  /** 制作进度 0–100（兼容字段：旧"制作中"藏品并入堆积中后仍保留进度） */
  progress?: number;
  note?: string;
  /** 公开制作说明（指南 11）：与私密 note/buildLog 分开，公开展品页会展示；
   *  私密两列由 cabinetprivacy 钩子按身份过滤，本列公开可读。 */
  craftNote?: string;
  /** 制作日志入口（规范 §07.1 制作中具备进度和日志入口） */
  buildLog?: string[];
  /** 批次13④：全部图片（读取端从 photo 文件字段派生，不入库——maxSelect=9，
   *  迁移 1793046401）。cover.url=选中封面（cover.photo 指定，缺省 photos[0]）；
   *  详情抽屉消费本数组（缩略条+灯箱），卡片只吃 cover 零改动。 */
  photos?: ModelPhoto[];
}

/** 虚拟收藏：预拼装完成获得，独立统计，不冒充实体拥有（规范 §07.1） */
export interface VirtualCollectible {
  isPublic?: boolean;
  reviewKey?: string;
  /** B5 审查修：打开编辑器时捕获的服务端 updated 基线（读取端派生不入库，
   *  提交时作 expectedUpdatedAt；提交时重读会把别设备的新修改当自己的基线=旧表单覆盖洞） */
  baseUpdated?: string;  id: string;
  ownerId: string;
  modelName: string;
  modelId: string;
  /** 完成方式：快速体验 / 自由完成 */
  mode: "quick" | "free";
  completedAt: string;
  cover: CoverStyle;
  achievementIds: string[];
  /** 批次13④：多图（owned_models 同构同批——用户拍板 Q2 实体+虚拟语义统一；
   *  读取端派生不入库，maxSelect=9 迁移 1793046401 两集合同放宽） */
  photos?: ModelPhoto[];
}

/** 收藏集内容块类型（规范 §04.2：标题/段落/藏品组/横幅/分隔线，纵向模块编排）
 *  wishlist：心愿单 —— 期望拥有但尚未入柜的模型（与已拥有藏品同集编排） */
export type BlockKind = "title" | "paragraph" | "models" | "wishlist" | "banner" | "divider";

/**
 * 心愿条目：收藏集中"期望拥有的模型"。
 * 采用快照内嵌（名称+封面+备注）而非 ID 引用：
 * 心愿对象尚不属于用户，是记录当下意愿的快照，商品库变化不影响已发布内容。
 */
export interface WishItem {
  id: string;
  modelName: string;
  brand?: string;
  cover: CoverStyle;
  /** 心愿理由/备注（选填，如"等再版"、"年终奖奖励自己"） */
  note?: string;
}

export interface CollectionBlock {
  id: string;
  kind: BlockKind;
  /** 标题/段落文本 */
  text?: string;
  /** 藏品组：引用藏品 ID（引用而非重复上传，底层藏品数据唯一） */
  modelIds?: string[];
  /** 心愿单：期望拥有的模型快照列表 */
  wishes?: WishItem[];
  /** 横幅封面 */
  cover?: CoverStyle;
}

/** 收藏集：展柜内部创作功能，非独立一级模块（规范 §04.2） */
export interface CollectionSet {
  reviewKey?: string;
  /** B5 审查修：打开编辑器时捕获的服务端 updated 基线（读取端派生不入库，
   *  提交时作 expectedUpdatedAt；提交时重读会把别设备的新修改当自己的基线=旧表单覆盖洞） */
  baseUpdated?: string;  id: string;
  ownerId: string;
  ownerHandle: string;
  title: string;
  subtitle?: string;
  cover: CoverStyle;
  blocks: CollectionBlock[];
  updatedAt: string;
  isPublic: boolean;
}

/* ---------- 3D 预拼装（Build Lab） ---------- */

/** 水口（Gate）：零件上的浇口位置标注 */
export interface Gate {
  id: string;
  /** 位置描述（如"左侧边缘中部"）；精确坐标由三维资产提供 */
  position: string;
}

/** 零件：具备真实板件编号（如 A12），水口列表，以及空壳 Demo 用的视口百分比坐标 */
export interface Part {
  id: string;
  /** 真实板件编号，如 A12（规范 §06.4 点击零件显示编号） */
  code: string;
  name: string;
  runnerId: string;
  gates: Gate[];
  /** 装配后位置：x/y 为视口百分比（0–100，2D 回退层直接使用）；
   *  z 为三维场景深度（世界单位，正值朝观察者），供 R3F 视口分层，
   *  精确坐标最终由三维资产（glTF）提供 */
  position: { x: number; y: number; z?: number };
  /** 演示用零件块尺寸（px）与颜色 */
  size?: { w: number; h: number };
  color?: string;
}

/** 板件（Runner）：一组零件的载体 */
export interface Runner {
  id: string;
  code: string;
  name: string;
  partIds: string[];
}

/** 装配步骤：每一步具备可重现的装配快照（规范 §06.4 状态跳转） */
export interface AssemblyStep {
  id: string;
  index: number;
  title: string;
  /** 本步骤安装的零件 ID 列表 */
  partIds: string[];
  /** 操作提示（如"注意水口修整位置"） */
  hint?: string;
  /** 是否关键步骤（跳过时仍需更新实际装配状态） */
  isKey?: boolean;
}

/** 型号列表页使用的摘要信息 */
export interface BuildModelSummary {
  id: string;
  name: string;
  series: string;
  /** 品类（高达/机甲、机娘、手办/雕像……见 config.buildConfig.categories） */
  category: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  cover: CoverStyle;
  /** 数据精度：verified 已验证 / beta 测试版（未核实不标精确） */
  integrity: DataIntegrity;
  /** 预计快速体验分钟数：有验证数据才显示（规范 §05.2） */
  estQuickMinutes?: number;
  partsCount: number;
  stepsCount: number;
  /** 卡片排版开关（build_models.layout；undefined=显示，显式 false 才隐藏） */
  layout?: BuildCardLayout;
}

/** 预拼装卡片信息行开关（管理员「内容」页签可调；骨架不变，只控行显隐） */
export interface BuildCardLayout {
  /** 系列·品类·难度行 */
  showSeriesRow?: boolean;
  /** 零件·步骤·预计时长行 */
  showScaleRow?: boolean;
}

/** 预拼装型号展示层 CMS 行（build_models 集合，迁移 1796400001）。
 *  几何 parts/steps/runners 仍走 Blender 管线代码，本表只存展示字段。 */
export interface BuildModelCms {
  modelId: string;
  name: string;
  series: string;
  category: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  integrity: DataIntegrity;
  /** 0=未设置（读取端转 undefined，beta 不显示预计时长教义不变） */
  estQuickMinutes?: number;
  partsCount: number;
  stepsCount: number;
  sourceNote?: string;
  cover: CoverStyle;
  layout?: BuildCardLayout;
}

/** 型号完整资料包（规划 §03.3：版本/授权记录、板件、零件标号、水口、步骤依赖等） */
export interface BuildModelDetail extends BuildModelSummary {
  /** 数据来源与授权说明（工作台"更多"中可查看） */
  sourceNote: string;
  runners: Runner[];
  parts: Part[];
  steps: AssemblyStep[];
}

/** 拼装会话状态：记录特定用户、模型版本、步骤状态与跳过情况（规划 §08） */
export interface BuildSessionState {
  modelId: string;
  /** 当前已完成到的步骤序号（0 表示未开始） */
  stepIndex: number;
  speed: number;
  mode: "quick" | "free";
  /** 跳过过的步骤 ID（跳过也要更新实际装配状态） */
  skippedStepIds?: string[];
  /** M5-B 布局形态：linear 线性顺序（默认）/ byPart 按部位自由拼装。
   *  旧档无此字段静默视为 linear（零迁移）；与 mode 正交（播放风格不变） */
  layout?: "linear" | "byPart";
  /** M5-B：byPart 下的有效步骤次序（步骤 id 全排列）。
   *  非法排列（增删/重复/未知 id）读取时静默回落 linear，同未知 mode 先例 */
  stepOrder?: string[];
  completedAt?: string;
  updatedAt: string;
}

/** 成就（完成徽章等） */
export interface Achievement {
  id: string;
  name: string;
  desc: string;
  icon: string;
}

/* ---------- 展柜展示 ---------- */

/** 展柜布局样式（规范 §07.2：精选 / 紧凑，切换不改数据；原「标准网格」因与精选同形已去） */
export type CabinetLayout = "gallery" | "compact" | "single";

/** 实体收藏排序字段（展柜右上角 chips：录入时间 / 入手价格） */
export type CabinetSortKey = "addedAt" | "price" | "name";

/** 排序方向（点选中的排序字段翻转升/降序） */
export type CabinetSortDir = import("@lemo/cabinet/filters").CabinetSortDir;
