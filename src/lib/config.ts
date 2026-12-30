/**
 * ============================================================
 * 乐模 LEMO —— 全局可调参数配置
 * 依据：两份文档中所有"可调整/待验证"的业务参数集中在此，
 *       修改行为只需改这个文件，不必翻找页面代码。
 * 不拆分的论证（2026-10 重构裁决）：179 行、分区横幅完备，是"魔法数字集中注释"
 *   风格约定的本体；storageKeys（存储契约）与 CabinetStatus 两处硬编码都在其中，
 *   移动即触发整体同步义务，收益仅是 8 个小节变 8 个文件。
 * 预案：若未来超过 300 行，按现有分区横幅（横线条注释）边界切分子文件 + barrel 保
 *   "@/lib/config" 路径不变；storageKeys 与 CabinetStatus meta 必须留在同一子文件。
 * ============================================================
 */
import { accountMode } from "@lemo/auth/edition";
import type { BanDuration, CabinetSortKey, CabinetStatus, ModPartLicense, OrgKind, PostStatus, ReportReason, ReportStatus, ShopPlatform, SensitiveWordCategory, UserGender } from "./types";

/* ---------- 站点信息 ---------- */
export const siteConfig = {
  name: "乐模",
  en: "LEMO",
  slogan: "3D 真实预拼装 × 个人数字展柜",
} as const;

/* ---------- 备案公示（页脚常驻） ----------
   合规口径：ICP 备案号与公安联网备案号必须在站内可见，且都链官方查询页
   （原始要求见 docs/DEPLOY.md §9「合规两件」）。号码来自备案回执，不写死进组件，
   换主体（个人 → 企业）或换域名时只改这一处。
   ICP → beian.miit.gov.cn；公安 → beian.mps.gov.cn 的 webSearch + code 参数，
   code 必须与号码里的数字一致，否则官方查询页会查不到本站。 */
export const filingConfig = {
  icp: {
    label: "黑ICP备2026013430号-1",
    href: "https://beian.miit.gov.cn/",
  },
  police: {
    label: "黑公网安备23018402000220号",
    code: "23018402000220",
    href: "https://beian.mps.gov.cn/#/query/webSearch?code=23018402000220",
  },
} as const;

/* ---------- 底部导航：五位布局（向小红书看齐） ----------
   首页 / 改件 / 发布（中央红色 + 按钮）/ 展柜 / 我
   2026-12-05 用户令：改件恢复为独立发现页并占原「预拼装」位；
   预拼装（品牌型号列表 /build）改由工具箱「3D 预拼装」入口与旧链接直达。
   展柜是双核心功能之一，占据原消息位并常驻高亮突出；
   消息入口收进顶栏铃铛与「我的」菜单（/notifications）。
   收藏集功能整体暂存：代码保留，入口移除。 */
export const navItems = [
  { key: "home", label: "首页", href: "/", icon: "home" },
  { key: "parts", label: "探索", href: "/mod-parts", icon: "parts" },
  { key: "publish", label: "发布", href: "/publish", icon: "publish" },
  { key: "cabinet", label: "展柜", href: "/cabinet", icon: "cabinet" },
  { key: "me", label: "我", href: "/me", icon: "me" },
] as const;

/** 需要隐藏底部导航的路由前缀（3D 工作台可临时隐藏底部导航；
 *  批次9：帖子详情页全屏化——贴吧贴页语义，吸底快速回复栏取代 BottomNav；
 *  详情页保留 TopBar 返回（风险 R7，CDP 移动+桌面双验证）；
 *  批次12："/messages/" 带斜杠=仅聊天子路由全屏（吸底输入栏让位），
 *  /messages 会话列表页保留 BottomNav——与 "/build/" 列表页保留同构） */
export const fullscreenRoutePrefixes = ["/build/", "/admin", "/posts/", "/messages/", "/mod-parts/"] as const;

/** 需要隐藏底部导航的精确路由（发布页全屏沉浸式，向小红书看齐；
 *  /agent 为独立全屏任务布局：自带顶部导航 + 吸底输入栏，不叠站点顶栏/底栏） */
export const fullscreenExactRoutes = ["/publish", "/publish/mod-part", "/me/edit", "/agent", "/notifications", "/search", "/login", "/verify"] as const;

/** 判断某路径是否需要全屏（隐藏底部导航）；/build 列表页保留导航 */
export function isFullscreenRoute(pathname: string): boolean {
  if (!pathname) return false;
  if ((fullscreenExactRoutes as readonly string[]).includes(pathname)) return true;
  if (/^\/me\/parts\/[^/]+\/place$/.test(pathname)) return true;
  return fullscreenRoutePrefixes.some(
    (prefix) => pathname.startsWith(prefix) && pathname !== "/build"
  );
}

export const pairedSite = accountMode(
  process.env.NEXT_PUBLIC_LEMO_EDITION,
  process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT,
  process.env.NEXT_PUBLIC_LEMO_BACKEND,
) === "paired";

/** 恢复论坛时同时切回首页频道与投稿板块，历史帖子和审核数据始终保留。 */
export const forumEnabled = pairedSite;

// 公开链接只按构建目标生成，不使用请求 Host、授权回跳地址或 PB 的 API 域名。
export const publicOrigin = pairedSite ? "https://lemo67.net" : "https://lemo67.com";
export function publicUrl(path: string) {
  return new URL(path, publicOrigin).href;
}

// 兼容未切换的现网。两端使用同一个构建参数，PB 单独校验请求。
const edition = process.env.NEXT_PUBLIC_LEMO_EDITION;
export const internationalEdition = edition === "international";
export const domesticEdition = !!edition && edition !== "legacy" && !internationalEdition;
// 国际图文与私稿共用保留前缀。无效后缀也不能作为旧帖编号发给原站。
export function isPublicationId(id: string, target = "post") {
  return target === "post" && (id.startsWith("pub_") || id.startsWith("intl_"));
}
const localReturn = process.env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN;
export const domesticOrigin = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "") &&
  localReturn && /^http:\/\/127\.0\.0\.1:\d+$/.test(localReturn) ? localReturn : "https://lemo67.com";
const communityOrigin = process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN;
export const communityEntry = edition === "cn" && (communityOrigin === "https://lemo67.net" ||
  (/^http:\/\/localhost:\d{1,5}$/.test(communityOrigin ?? "") &&
    /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "")));
export const homeTabs = [
  { key: "plaza", label: "发现" },
  ...(forumEnabled ? [{ key: "forum", label: "论坛" }] as const : []),
  { key: "news", label: "资讯" },
  { key: "official", label: "官方" },
] as const;

/* ---------- 论坛板块（规划 §05.1 初始分区） ---------- */
export const forumBoards = [
  "作品展示",
  "制作交流",
  "模型讨论",
  "堆积收藏",
  "求助问答",
] as const;

/** 帖子排序方式（批次11：+热帖；服务端排序映射见 api/posts.ts SORT_MAP，
 *  三序统一 `-pinned` 前缀 = 置顶帖恒排最前，贴吧列表语义） */
export const postSorts = [
  { key: "lastReply", label: "最新回复" },
  { key: "newest", label: "最新发布" },
  { key: "hot", label: "热帖" },
] as const;

/** 帖子分类（首页渠道条「分类」筛选 + 发布页「分类标签」一键打标，共用这一份）。
 *
 *  **复用 posts.tags json 列，不新增字段、不写迁移、不动后台**：一个分类 = 一组
 *  标签别名，帖子标签里出现任一别名即算命中。
 *  `tags` 是别名数组而不是单值，因为标签是作者自由打的（发布页 chip 只是给了
 *  一个稳定入口，正文 `#话题` 照样抽）——最常见的写法「机甲娘」若不在别名里，
 *  就会两个分类都不命中，筛选看起来像坏了。
 *
 *  筛选值**只从这份白名单取**：api 层 `categoryFilter` 按 key 查表拼 filter，
 *  任何未知 key 一律当"不筛"处理，用户输入永远进不了 filter 串。
 *
 *  服务端写法有硬约束（本地 PB 探针实证，详见 docs/LESSONS.md §八）：
 *  json 列上 `tags="机甲"` **恒 0 命中**（`=` 比的是整列 json 值，不是元素）；
 *  裸 `tags~"机甲"` 会把「机甲娘」一起吃掉（LIKE 子串）；
 *  只有 **`tags~'"机甲"'`（LIKE 模式里带上 JSON 的双引号）才是元素级精确匹配**。
 *  故新分类只需在此加一行，匹配语义由 api 层统一保证。 */
export const postCategories = [
  { key: "机娘", label: "机娘", tags: ["机娘", "机甲娘"] },
  { key: "机甲", label: "机甲", tags: ["机甲"] },
  /* 其他 = 上面几类都没命中的帖（没打标签，或标签不在白名单里）。
     tags 刻意留空：它没有自己的标签可写，匹配语义由 api 层反向实现
     （categoryFilter 拼 `tags!~…` 合取、matchCategory 取反），写入端不提供该选项。 */
  { key: "其他", label: "其他", tags: [] as const },
] as const;

/** 分类筛选的类型出口（组件 state 用；`""` = 全部/不分类，刻意不进 postCategories
 *  ——它不是一个分类，是"不筛"，混进去会让 publish 页与筛选行各写一份特例） */
export type PostCategoryKey = (typeof postCategories)[number]["key"] | "";

/** 帖子生命周期状态展示元数据（迁移 1793132800）：后台处置面板与 /me/drafts 共用，
 *  UI 不硬编码枚举（同 CabinetStatus meta 纪律）。hint 是给操作者看的后果说明，
 *  不是装饰——「移入回收站」与「彻底删除」必须让人一眼看出可逆性差别。 */
export const postStatusMeta: Record<PostStatus, { label: string; hint: string }> = {
  published: { label: "已发布", hint: "公开可见" },
  pending: { label: "待审核", hint: "作者已重新发布，等管理员放行后才公开" },
  draft: { label: "草稿", hint: "已退回作者草稿箱，仅作者可见" },
  removed: { label: "回收站", hint: "已移除，30 天后彻底删除，期间可恢复" },
};

/** 回收站保留天数。**与 backend/pb_hooks/lifecycle.pb.js 的 RETENTION_DAYS 两处同步**
 *  （同款纪律见 uploadConfig 与迁移的双向注释）：这里是 UI 倒计时文案的依据，
 *  那里是 cron 硬删的判据，改一处不改另一处 = 界面说还有 3 天、实际明天就删。 */
export const recycleRetentionDays = 30;

/* ---------- 数字展柜 ---------- */

/** 藏品状态展示元数据：文案 + 视觉（不只靠颜色，均有文字标签）
 *  v0.3.0 四值枚举，键序 = 展示序（收藏展示居首位） */
export const cabinetStatusMeta: Record<
  CabinetStatus,
  { label: string; tone: "neutral" | "warning" | "success" | "info" }
> = {
  display: { label: "收藏展示", tone: "success" },
  reserved: { label: "预定中", tone: "info" },
  stash: { label: "堆积中", tone: "neutral" },
  done: { label: "已完成", tone: "success" },
};

/** 展柜主分区标签（M4：收藏集入口恢复上线 —— 编辑器/公开页链路已完整） */
export const cabinetSections = [
  { key: "physical", label: "实体收藏" },
  { key: "virtual", label: "虚拟收藏" },
  { key: "sets", label: "收藏集" },
] as const;

/** 实体收藏内的状态筛选（四值，收藏展示居首位） */
export const cabinetStatusFilters: { key: CabinetStatus | "all"; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "display", label: "收藏展示" },
  { key: "reserved", label: "预定中" },
  { key: "stash", label: "堆积中" },
  { key: "done", label: "已完成" },
];

/** 展柜浏览偏好，公开展柜不提供价格排序。 */
export const cabinetSorts = [
  { key: "addedAt", dir: "desc", label: "最新入柜" },
  { key: "addedAt", dir: "asc", label: "最早入柜" },
  { key: "price", dir: "desc", label: "价格从高到低" },
  { key: "price", dir: "asc", label: "价格从低到高" },
  { key: "name", dir: "asc", label: "名称排序" },
] as const satisfies readonly { key: CabinetSortKey; dir: "asc" | "desc"; label: string }[];

export const cabinetLayouts = [
  { key: "gallery", label: "画廊" },
  { key: "compact", label: "紧凑陈列" },
  { key: "single", label: "单列大图" },
] as const;

/* ---------- 3D 预拼装工作台 ---------- */
export const buildConfig = {
  /** 播放速度档位（规范 §06.2：1×/2×/4×） */
  speeds: [1, 2, 4],
  /** 快速模式自动播放的基础步进间隔（毫秒），实际间隔 = 基础值 / 速度 */
  baseStepIntervalMs: 2600,
  /** 型号品类筛选（规划 §01：初期重点圈层；2026-11-15 王睿令加「机娘」分区，
   *  与 mod_parts.category select 值表同步——迁移 1795000000 幂等补值） */
  categories: ["全部", "高达/机甲", "机娘", "手办/雕像", "军事", "汽车", "原创"] as const,
  /** 会话存档 localStorage 键前缀（退出前自动保存、断点恢复） */
  sessionStoragePrefix: "lemo.build.session.",
  /** 进度列表（继续上次进度）使用的键 */
  indexStorageKey: "lemo.build.sessions",
} as const;

/* ---------- 互动变更广播 ---------- */
/** 同页广播事件名：lib/interactions.ts（hook 订阅）与 api/interactions.ts
 *  （写穿回拉后广播）共用——沉底 config 防 api↔lib 循环 import */
export const INTERACTION_EVENT = "lemo:interactions";

/* ---------- 改件品类白名单（Batch 02B 多选筛选的唯一真相源） ---------- */
/** 品类白名单（不含「全部」）：与 `buildConfig.categories`、mod_parts.category 的
 *  select 值表同源。服务端 filter 构造与快照解析都走它——避免"UI 能选、服务端不认"
 *  或反过来的漂移。 */
export const MODPART_CATEGORY_KEYS: readonly string[] = buildConfig.categories.filter((c) => c !== "全部");

/**
 * 多品类规范化：只保留白名单值、去空格、去重、**按码点排序（确定性 canonical 形态）**。
 * 排序是为了让「选 机娘 + 高达」与「选 高达 + 机娘」产生同一个查询归属键与同一份快照，
 * 否则点选顺序不同会被判成两套条件（归属校验与返回保持都会错）。
 */
export function normalizeModPartCategories(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const set = new Set<string>();
  for (const value of input) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed && MODPART_CATEGORY_KEYS.includes(trimmed)) set.add(trimmed);
  }
  return [...set].sort();
}

/* ---------- 展柜「添加藏品」同页唤起 ---------- */
/** 底部导航「+ → 添加藏品」在**已经在展柜页**时用它唤起添加抽屉：
 *  同路径 push 只改 hash，App Router 不保证派发 hashchange（评审 P1 实测抽屉打不开），
 *  故直接派发同页事件；CabinetView 监听后走同一个 openAddNew。 */
export const CABINET_ADD_EVENT = "lemo:cabinet-add";

/* ---------- 首页搜索入口（顶栏） ---------- */
/** 顶栏搜索图标 → 首页渠道条的搜索框：渠道条首屏隐藏（往下滑才拉出），
 *  点图标时先把它唤出并展开输入框，避免「点了搜索却看不到输入框」。
 *  两处组件不共享状态，故用同页事件收口。 */
export const HOME_SEARCH_EVENT = "lemo:home-search";

/* ---------- 本地持久化键（首版 mock 持久化，后端接入后替换为接口） ---------- */
export const storageKeys = {
  searchPaused: "lemo.search.paused.v1",
  /** 「我的笔记」同标签页的返回位置，按账号隔离。 */
  myPostsPositionPrefix: "lemo.my-posts.position.",
  /** 用户自行添加的实体藏品 */
  addedModels: "lemo.cabinet.added",
  /** 已删除实体藏品的墓碑 id 列表（批次3）：mock 种子内容（om1-om11）无远程行，
   *  删除后 getOwnedModels 会重新并入 mock 基，须按此列表过滤才能跨刷新持久消失 */
  deletedModels: "lemo.cabinet.deleted",
  /** 藏品录入草稿（表单容错：网络失败/中断保留未提交内容） */
  addItemDraft: "lemo.cabinet.addItemDraft",
  /** 预拼装完成生成的虚拟收藏 */
  virtualCollectibles: "lemo.cabinet.virtual",
  /** 用户创建的收藏集 */
  userSets: "lemo.cabinet.userSets",
  /** 收藏集编辑器草稿 */
  setEditorDraft: "lemo.cabinet.setEditorDraft",
  /** 展柜布局偏好 */
  cabinetLayout: "lemo.cabinet.layout",
  /** 展柜实体收藏排序偏好（{ key: CabinetSortKey, dir: CabinetSortDir }） */
  cabinetSort: "lemo.cabinet.sort",
  /** 预拼装型号收藏（星标；首版无后端集合，本机记录） */
  buildFavorites: "lemo.build.favorites",
  /** 零件改色覆盖表（预拼装工作台）：{ [modelId]: { [partId]: "#rrggbb" } }。
   *  同 buildFavorites 先例：首版只落本机、不写穿 build_sessions（接服务器时
   *  只换这一层的读写，组件与 store 零改动） */
  buildPartColors: "lemo.build.partColors",
  /** 改色方案存档（预拼装工作台）：{ [modelId]: ColorScheme[] }，命名方案可套用/删除。
   *  同 buildPartColors 先例只落本机；与覆盖表分开键，清覆盖表不动方案库 */
  buildColorSchemes: "lemo.build.colorSchemes",
  /** 帖子点赞记录（喜欢） */
  likedPosts: "lemo.posts.liked",
  /** 帖子收藏记录（我的收藏） */
  favoritedPosts: "lemo.posts.favorited",
  /** B5：写穿失败/离线期的互动待确认账（启动对账时 remote ∪ pending 为准） */
  interactionPending: "lemo.interactions.pending",
  /** 本机发布的帖子（演示闭环：发布后首页客户端合并展示） */
  localPosts: "lemo.posts.local",
  /** 从未写穿服务器的本机帖 id（publishPost 的 mode="local" 回落路径登记）：
   *  对账时这些 id「查无行」属正常状态，不能被判定为已删除而隐藏——否则
   *  「暂存本机」的内容会从作者自己的首页消失（假成功真丢失的同源形态） */
  pendingLocalPosts: "lemo.posts.local.pending",
  /** 对账判定服务器已无行的本机帖 id（首页流合并前据此过滤）。只隐藏不删除：
   *  副本仍留在 localPosts 里，万一误判也不销毁用户唯一的一份内容 */
  staleLocalPosts: "lemo.posts.local.stale",
  /** 发帖自动草稿的本机快照键前缀（批次14，值=PostDraftSnapshot）：
   *  完整键 = 前缀 + uid，一人一条（后写覆盖前写，多标签页同账号 = 最后动手的那个赢）。
   *  与服务器草稿行（posts.status=draft）是两层兜底：本机快照防「打字中就被截断」，
   *  服务器行防「换设备/清了缓存」。见 featureFlags.postDraftAutosave */
  postDraftPrefix: "lemo.post.draft.",
  /** 小乐桌宠拖拽位置（{x,y} 像素；无键 = 默认侧挂锚点） */
  mascotPos: "lemo.mascot.pos",
  /** 小乐桌宠开关（"0" = 用户收起；/agent 页头可重新打开） */
  mascotEnabled: "lemo.mascot.enabled",
  /** 小乐首次欢迎气泡已播标记 */
  mascotWelcomed: "lemo.mascot.welcomed",
  /** 打开 /agent 前的入口页路径（sessionStorage）：/agent 是全屏路由，进来后读不到来源，
   *  只能靠交接时记一下。只存路径，文案与资源名都由服务端白名单重查。 */
  agentEntry: "lemo.agent.entry",
} as const;

/* ---------- 小乐桌宠（agent 批A） ---------- */
export const mascotConfig = {
  /** 每段连续闲置只判定一次，没抽中就保持清醒。 */
  sleepAfterMs: 5 * 60_000,
  sleepChance: 0.2,
  napMs: 20_000,
  /** 指针移动超过该像素数判为拖拽而非点击 */
  dragThresholdPx: 6,
  /** 连点开始时为每组表情和台词抽取一次持续次数，包含上下限。 */
  tapGapMs: 600,
  tapsPerMood: { min: 4, max: 10 },
  welcomeText: "我是小乐，点我一下试试？",
  hintText: "点我，聊两句",
  /** 待机点击的随机台词：每组换一句，配合表情 + 爱心做可爱反馈 */
  tapLines: [
    "嘿嘿，被我发现你在看我啦。",
    "今天想做哪台机体？我都好奇。",
    "点我一下，灵感 +1！",
    "要不要算算比例？我最拿手啦。",
    "涂装前记得通风，也要戴好口罩哦。",
    "偷偷说：工具箱里有三个小帮手。",
    "水口慢慢剪，急了容易缺肉。",
    "我在这里待机，也在等你。",
  ],
  /** 睡着被戳醒的台词（与 tapLines 分开，醒来的语气更软） */
  wakeText: "唔…被你戳醒啦。",
  /** 气泡动作：进对话 / 收起桌宠（触屏没有 hover，收起入口放气泡里） */
  chatCta: "聊两句",
  /** 气泡内「收起」按钮文案；2026-12-02 口径：点击它=收起桌宠（出唤回胶囊） */
  closeCta: "收起",
  /** 气泡右上角裸 × 的无障碍名称：只收起气泡，桌宠留在原地 */
  bubbleCloseLabel: "收起气泡",
  /** 「收起」按钮的无障碍名称：收起桌宠（出唤回胶囊） */
  petCloseLabel: "收起小乐",
} as const;

/* ---------- 图片上传（批次3④，批次13③④ 扩充） ----------
   必须与 backend/pb_migrations/1792355200_add_photo_file_fields.js 的 photo
   FileField（maxSize/mimeTypes）保持一致：前端先拦（省一次往返），服务端守底。
   改限制 = 两处同步改（迁移只增不改原则下需追加新迁移）。
   批次13：maxPhotos 与迁移 1793046401 的 maxSelect=9 两处同步（同款纪律）；
   压缩参数见 src/lib/image.ts（上传出口 core.uploadPhoto 统一压缩，GIF 直通保动图）。 */
export const collectionPartLimit = 20;

export const uploadConfig: { maxBytes: number; mimeTypes: readonly string[]; maxPhotos: number } = {
  /** 单图大小上限（字节）；与 FileField.maxSize 一致 */
  maxBytes: 5 * 1024 * 1024,
  /** 允许的 MIME 白名单；与 FileField.mimeTypes 一致（PB 不支持通配符） */
  mimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"],
  /** 单次提交多图上限（批次13④ 用户拍板 Q3=9；批次14 帖子沿用同一数字）；
   *  与迁移双处同步：1793046401（owned_models/virtual_collectibles）+
   *  1793400000（posts）的 photo.maxSelect 都是 9——服务端守底、本常量先拦（第 10 张
   *  toast），改上限 = 本行 + 追加新迁移（迁移只增不改） */
  maxPhotos: 9,
};

/* ---------- 改件 3D 文件直传（M1-c；与图片通道**刻意不同**） ----------
   文件不进 PocketBase（不进 pb_data）：字节走浏览器 → OSS 直传，库里只存对象键
   mod_parts.glbKey。上限的理由是 worker 的内存账而不是 OSS 的账（OSS 单次 PUT 上限 5GB）：
   gltf-transform 处理是内存密集，2C2G 上给 worker 的额度先按 512MB 设计，
   抬高本上限 = 同时抬高 worker 的 mem_limit，两处一起动才成立。 */
export const modGlbConfig: {
  formats: readonly string[];
  maxBytes: number;
  contentType: string;
  putExpiresSec: number;
  readExpiresSec: number;
  keyPrefix: string;
} = {
  formats: ["glb", "stl"],
  /** 单文件上限 32MB。**这是测出来的，不是拍的**（2026-11-04 worker/mem-probe.mjs，
   *  真件 234 件 parts.glb 4.35MB）：worker 启动常驻 RSS 68MB，跑一遍 weld+dedup+prune+
   *  resample+draco 峰值 114MB ⇒ 工作集 ≈ 46MB / 4.35MB 输入 ≈ **10.7× 输入**。
   *  按此线性估：32MB → ~410MB（给 worker 的 512MB 上限留 ~100MB 余量）；
   *  原本写的 100MB → ~1.1GB，这台 2C2G（实测空闲 ~654MB）必被 OOM 杀。
   *  ⚠ 抬这个数 = 同时抬 worker 的 mem_limit，且要先解决"谁给这台机器加内存"；
   *  另注：10.7× 是从单点外推，真正 30MB 级的实测要等一个大文件。 */
  maxBytes: 32 * 1024 * 1024,
  /** 服务端定值并参与签名；客户端 PUT 必须带同一个头（见 src/lib/oss.ts 头注） */
  contentType: "model/gltf-binary",
  /** 上传票据有效期 15 分钟：够传满 32MB 上限还有富余，短到"关掉页面就作废"。
   *  客户端的 PUT 超时也是从这个值推出来的（modparts.ts putGlbToOss），不另拍数字。 */
  putExpiresSec: 900,
  /** 读取票据有效期 1 小时（播放/下载共用；M1-f 决定要不要改 CDN 鉴权） */
  readExpiresSec: 3600,
  /** 对象键前缀。**必须与 pb_hooks/modparts.pb.js 里的前缀守卫同值**——
   *  改这一行不改钩子 = 任何人都能把 glbKey 指向别人的对象 */
  keyPrefix: "mod-parts",
};

/** 模型文件扩展名 → 服务端定值 Content-Type（参与预签名，客户端 PUT 必须带同一个头）。
 *  2026-11-15 STL 批：.stl 走 model/stl；返回 null = 不收的扩展名（路由据此 400）。 */
export function modModelContentType(fileName: string): string | null {
  const n = fileName.toLowerCase();
  if (n.endsWith(".glb")) return "model/gltf-binary";
  if (n.endsWith(".stl")) return "model/stl";
  return null;
}

/** 对象键扩展名（服务端从文件名定值；与 modModelContentType 同源判据） */
export function modModelExt(fileName: string): string | null {
  const n = fileName.toLowerCase();
  if (n.endsWith(".glb")) return ".glb";
  if (n.endsWith(".stl")) return ".stl";
  return null;
}

/* ---------- 每人配额（M1-h，2026-11-11 王睿拍板：20 件 + 640MB） ----------
   件数 = 本人 mod_parts 行数（含草稿——草稿也占桶字节）；
   容量 = 本人 upload_jobs succeeded 的 originalBytes 合计（**保守口径**：换件重传的
   旧件也计入，宁可算多不算少；精确到"当前在桶字节"要列桶，RAM 刻意不给 ListObjects）。
   双闸 = 签发路由 + create 钩子（与 glbKey 前缀守卫同款：路由拦"索取票据"，
   钩子拦"绕路由直接建行"）。⚠ 钩子侧字面量与本处两处同步（JSVM 不能 import 前端常量）。 */
export const modQuota = {
  maxParts: 20,
  maxBytes: 640 * 1024 * 1024,
};

/* ---------- 个人资料（批次10） ----------
   与 users.gender SelectField values 同列表（迁移 1792787200，两处同步约定同
   uploadConfig 注释）；UI 消费本常量不硬编码枚举（§四 站6）。 */
export const genderOptions: UserGender[] = ["保密", "男", "女"];

/* ---------- 功能开关（规范 §08.2 广告规则等策略集中管理） ---------- */
export const featureFlags = {
  /** 暂时封存展柜海报，保留原有配置和生成能力。 */
  cabinetPosters: false,
  /** 封存镇柜之宝，保留原有选件和故事，独立于顶部展台。 */
  cabinetTreasures: false,
  /** 发现广场可投放品牌广告（必须带"广告/赞助"标识）。
   *  2026-10-22 关闭：当前只有运营后台手建的演示广告，没有真实投放，首页顶部那条
   *  「新品推广」属于演示噪声；要恢复只翻本开关（渲染侧 HomeTabs 判本标志 + 搜索态隐藏）。 */
  plazaAds: false,
  /** 论坛不插商业广告 —— 文档硬性要求，保持 false */
  forumAds: false,
  /** 3D 工作台不插入营销弹窗 —— 文档硬性要求，保持 false */
  workbenchAds: false,
  /** 批次11：论坛列表服务端分页（getPostsPaged + ForumFeedLoader 真分页）。
   *  false = 一键回旧路径（getPosts 一次 200 条 + HomeTabs 客户端 useMemo 排序过滤，
   *  回退只翻本开关不进代码 diff——计划细节⑤；离线/demoLocal 恒走旧路径，细节④）。
   *  原 adInsertIndex 死配置已删（批次11 清理：全仓零消费，广场已有固定顶部广告位）。 */
  serverPagedForum: true,
  /** 国内版仅保留通知与拉黑。私信开关独立控制收发、实时订阅与推送入口。 */
  privateMessages: !domesticEdition,
  userBlocks: true,
  /** 批次13③：广场列表服务端分页（getPlazaFeedPaged + PlazaFeedLoader 真分页，
   *  ForumFeedLoader/serverPagedForum 同款范本）。false = 一键回旧路径
   *  （getPlazaFeed 一次 ≤200 条 + HomeTabs 全量渲染）；离线/demoLocal 恒走旧路径。
   *  回退只翻本开关不进代码 diff。 */
  serverPagedPlaza: true,
  /** 批次14：发帖自动草稿总开关。false = 一键回退到"什么都没发生过"——
   *  发布页不再写本机快照、不再向服务器 upsert 草稿行、恢复提示与草稿箱里的
   *  「未提交」条目全部消失（已存在的草稿行由作者在草稿箱自行删除）。
   *  回退只翻本开关，不进代码 diff（serverPagedForum 同款语义）。 */
  postDraftAutosave: true,
  /** M0：改件总开关（PLAN v2 §5；M0-c 起改件并入预拼装「全部」）。
   *  false = 一键回退——预拼装的改件卡/「改件」分类/上传入口全部消失（页面回到
   *  纯型号形态），/mod-parts 条目页直访 404；数据表与读取路径保留。
   *  回退只翻本开关不进代码 diff（serverPagedForum 同款语义）。 */
  modPartsIndex: true,
  /** M1-c：改件文件直传总开关。false = 一键回退——签发路由恒 503、上传表单不再出现，
   *  已入库的改件条目与 glbKey 全部保留（只管"能不能传新文件"，不管"能不能看旧的"）。
   *  与 modPartsIndex 分层：关掉索引是整个改件域消失，关掉上传是域还在、只锁新投稿。
   *  回退只翻本开关不进代码 diff（serverPagedForum 同款语义）。 */
  modPartsUpload: true,
  /** agent 批A：小乐桌宠总开关。false = 一键回退——全站桌宠消失（含拖拽位置记忆
   *  保留不删），/agent 与 /tools 不受影响（serverPagedForum 同款语义）。 */
  mascot: true,
} as const;

/* ---------- 官方身份类型文案（规范 §05.3） ---------- */
export const orgKindMeta: Record<OrgKind, { label: string; icon: string }> = {
  brand: { label: "模型厂商", icon: "🏭" },
  shop: { label: "经销店铺", icon: "🏪" },
  studio: { label: "涂装工作室", icon: "🎨" },
  event: { label: "活动机构", icon: "🎪" },
};

/* ---------- 改件索引文案（M0；枚举与迁移 1793600000 两处同步，改选项=三处+新迁移） ---------- */

/** 授权三档（D1 默认 online；档位说明用于上传流程与条目页展示；tone 供 LicenseBadge，
 *  纪律：状态不只靠颜色——徽章均带文字） */
export const modPartLicenseMeta: Record<ModPartLicense, { label: string; desc: string; tone: "neutral" | "success" }> = {
  online: { label: "仅在线体验", desc: "只能在线观看与预览，不提供下载", tone: "neutral" },
  display: { label: "可下载展示档", desc: "可下载平台按所选精度生成的展示版文件", tone: "success" },
  original: { label: "可下载原始档", desc: "可下载设计师上传的原始文件", tone: "success" },
};

/** 改件无图封面的稳定渐变池（ModPart 无 cover 列，卡片按 id 哈希取对——
 *  色值为数据级兜底，先例同 mock 藏品封面；新增视觉常量勿改 tokens 既有变量） */
export const modPartCoverPalette: [string, string][] = [
  ["#1e3a8a", "#60a5fa"],
  ["#78350f", "#d97706"],
  ["#0c4a6e", "#38bdf8"],
  ["#334155", "#cbd5e1"],
  ["#312e81", "#a5b4fc"],
  ["#134e4a", "#5eead4"],
];

/** 店铺平台（跳转索引外链来源） */
export const shopPlatformMeta: Record<ShopPlatform, { label: string }> = {
  xianyu: { label: "闲鱼" },
  taobao: { label: "淘宝" },
  wechat: { label: "微信小店" },
  other: { label: "其他平台" },
};

/* ---------- 内容举报（批次6③） ----------
   reason 枚举白名单三处同步：types.ReportReason / schemas.reportSchema /
   迁移 1792528005 reports.reason select values（改选项 = 三处 + 追加新迁移）。 */

/** 举报原因选项（ReportSheet 单选 chips；键序 = 展示序） */
export const reportReasons: { key: ReportReason; label: string }[] = [
  { key: "porn", label: "色情低俗" },
  { key: "abuse", label: "骚扰谩骂" },
  { key: "ad", label: "垃圾广告" },
  { key: "fraud", label: "诈骗谣言" },
  { key: "infringe", label: "侵权抄袭" },
  { key: "political", label: "涉政违规" },
  { key: "other", label: "其他" },
];

/** 举报原因 key → 中文文案（举报记录页展示；未知 key 兜底"其他"） */
export const reportReasonLabel = (key: string): string =>
  reportReasons.find((r) => r.key === key)?.label ?? "其他";

/** 处置状态元数据（超管在 PB /_/ 后台流转，前端只读；tone 复用 lm-badge--* 类） */
export const reportStatusMeta: Record<ReportStatus, { label: string; tone: "neutral" | "warning" | "success" }> = {
  pending: { label: "待处理", tone: "warning" },
  resolved: { label: "已处置", tone: "success" },
  rejected: { label: "未成立", tone: "neutral" },
};

/** 举报补充说明长度上限（ReportSheet textarea maxLength） */
export const reportDetailMax = 200;

/* ---------- 运营后台（批次7：/admin 中文可视化管理） ---------- */

/**
 * 敏感词分类选项（WordsPanel 单选 chips）—— 直接复用 reportReasons 的中文文案
 * （单一来源），去掉 infringe（侵权是内容归属争议，非"词"能命中，词库不收）。
 * 6 类与迁移 1792528006 sensitive_words.category select values 一致。
 */
export const sensitiveWordCategories: { key: SensitiveWordCategory; label: string }[] =
  reportReasons.filter(
    (r): r is { key: SensitiveWordCategory; label: string } => r.key !== "infringe"
  );

/**
 * 封禁时长选项（UsersPanel 封禁 Sheet）—— days=null 表示永久（远未来哨兵）。
 * admin.setUserBan 据此把选项换算成 bannedUntil 时刻；到期由 authRule
 * `bannedUntil < @now` 自动放行（无需 cron）。
 */
export const banDurations: { key: BanDuration; label: string; days: number | null }[] = [
  { key: "day", label: "1 天", days: 1 },
  { key: "week", label: "7 天", days: 7 },
  { key: "month", label: "30 天", days: 30 },
  { key: "forever", label: "永久", days: null },
];

/** 封禁时长 key → 中文标签（未知兜底"永久"） */
export const banDurationLabel = (key: string): string =>
  banDurations.find((b) => b.key === key)?.label ?? "永久";

/* ---------- 数据访问层参数 ---------- */
export const apiConfig = {
  /** 模拟网络延迟（毫秒）；仅 mock 回落路径使用。设为 0 关闭。 */
  mockLatencyMs: 250,
  /** 后端 API 基础地址（预留：自建 REST 网关时使用） */
  baseUrl: "/api",
  /**
   * 后端模式（M2：PocketBase 本地单二进制后端）：
   *   auto      —— 默认；探测 /api/health，可达走远程，不可达回落 mock
   *   pocketbase—— 强制远程（连接错误由调用方 catch 回落）
   *   mock      —— 纯前端演示（CI/离线环境）
   */
  backend: (process.env.NEXT_PUBLIC_LEMO_BACKEND ?? "auto") as "auto" | "pocketbase" | "mock",
  /** PocketBase 服务地址（本机或 VPS 单二进制部署） */
  pbUrl: process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "http://127.0.0.1:8090",
  /** 本地开发演示账号（backend/setup.mjs 创建；正式版换真实登录）。
   *  R-01：口令改为构建期注入；生产构建不设 NEXT_PUBLIC_LEMO_DEMO_PASSWORD → 空串，
   *  前端不再携带固定 demo 口令，ensureSession/演示按钮也会因空值停用。 */
  demoEmail: "demo@lemo.local",
  demoPassword:
    process.env.NEXT_PUBLIC_LEMO_DEMO_PASSWORD ??
    (process.env.NODE_ENV !== "production" ? "demo12345678" : ""),
} as const;

// 同一机体的不同商品版本共享 machineCode，关联始终使用 kits.id。
export const kitPhotoLimit = 9;
export const kitFields = {
  "machineCode": "机体编号",
  "productNo": "厂商品番",
  "version": "版本",
  "englishName": "英文名",
  "aliases": "别名",
  "productType": "商品类型",
  "pddGoodsId": "拼多多商品 ID",
  "jan": "包装条码（13 位）",
  "extraBarcodes": "其他包装条码（空格分隔）",
  "releaseDate": "发售日",
  "priceJpy": "日本含税标价（日元）",
  "sourceUrl": "商品来源",
  "manualUrl": "说明书来源",
  "photoCredit": "图片署名或图源名称",
  "photoSourceUrl": "图片来源页（HTTPS）",
  "janUrl": "条码来源"
} as const;
