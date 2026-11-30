/**
 * 帖子域（数据访问层拆分模块 5/8）—— 论坛 / 广场 / 个人主页帖子查询 / 本地发布。
 * 模式详见 ./index.ts 总纲；本域特有：论坛流不输出广告帖（规范 §08.2），
 * 广场流才含广告位；本地发布走"置顶插入 + 写穿"保证演示闭环。
 * 批次8：mock 垫底/兜底仅离线回落或本地演示放行（core.demoLocal 门控）——
 * 生产远程只出真实帖子，查询失败给空结果诚实展示，不回落 mock。
 */
import { featureFlags, postCategories, storageKeys } from "../config";
import { FORUM_POST_FIELDS, FORUM_USER_FIELDS, forumProjectionEnabled } from "../forumProjection";
import { findPostById, findUserById, mockAdSlots, mockPosts } from "../mock";
import { isServer, pb, persistedUserId, sessionHandle } from "../pocketbase";
import { adSlotSchema, commentSchema, parseRow, parseRows, postSchema } from "../schemas";
import type { AdSlot, CoverStyle, ModelPhoto, Post, PostComment, PostDraftSnapshot } from "../types";
import { storageGet, storageRemove, storageSet, uid } from "../utils";
import {
  applyPhotoEdit,
  currentOwnerId,
  demoLocal,
  derivePhotoList,
  listRows,
  mergeById,
  mockReturn,
  overlayAuthors,
  q,
  remoteBoot,
  result,
  rowByLegacyId,
  rk,
  serializeComment,
  serializeDraftPost,
  serializeNewPost,
  serializePost,
  uploadPhotoMulti,
  withId,
} from "./core";
import type { PhotoEdit, Row } from "./core";

/* ---------- photo 文件字段 → 图集 + 选中封面派生（批次5⑤ 单图 → 批次14 多图） ----------
   图片唯一真相源 = posts.photo 文件字段（coverSchema 刻意不含 url，序列化剥 url）；
   读取端从原始行派生三档图集 photos[]，并把**选中那一张**的 640x0 回填 covers[0].url
   ——与 owned_models 的 withPhotos 逐字同构（选中键命中→该图 / 缺省→photos[0] /
   无图→不设 url 落回预设渐变），卡片、详情页、展柜因此只有一套封面语义。 */

/** 照片挂载兜底渐变（covers 为空的纯文字帖传了图时造单元素数组承载 url） */
const PHOTO_GRADIENT: [string, string] = ["#e6eaf0", "#f2f5f8"];

/** covers json 列入库前剥派生 url（serializePost 内联同款规则；选中键 photo 必须留着入库） */
function coversForStore(covers: CoverStyle[]): CoverStyle[] {
  return covers.map(({ url: _u, ...c }) => c);
}

/** 清掉首元素的封面选中键与派生 url（用户改回预设渐变 / 图全删光时的落点） */
function clearCoverSelection(covers: CoverStyle[]): CoverStyle[] {
  return covers.map((c, i) => {
    if (i !== 0) return c;
    const { url: _u, photo: _p, focus: _focus, ...rest } = c;
    return rest;
  });
}

/**
 * 把「服务端最终图集 + 选中索引」折进 Post：covers[0] 的 photo(入库选中键)与
 * url(派生) 一并写；photoLg/photoFull 语义收窄为**选中那一张**（多图灯箱另吃 photos[]）。
 * coverIndex<0 / null 或图集为空 → 不写封面键（预设渐变封面：那是用户意图不是默认值）。
 */
function withPhotoSelection(post: Post, photos: ModelPhoto[], coverIndex: number | null): Post {
  if (!photos.length) return post;
  const chosen =
    coverIndex != null && coverIndex >= 0 ? photos[Math.min(coverIndex, photos.length - 1)] : null;
  if (!chosen) return { ...post, photos };
  const base = post.covers.length ? post.covers : [{ gradient: PHOTO_GRADIENT }];
  return {
    ...post,
    photos,
    covers: base.map((c, i) => (i === 0 ? { ...c, photo: chosen.filename, url: chosen.url } : c)),
    photoFull: chosen.urlFull,
    photoLg: chosen.urlLg,
  };
}

function withPostPhoto(row: Row, parsed: Post): Post {
  const photos = derivePhotoList(row);
  if (!photos.length) return parsed;
  // 选中键命中优先（covers[0].photo 是入库的用户意图）；未命中/缺省 → 首图
  const chosenName = typeof parsed.covers?.[0]?.photo === "string" ? parsed.covers[0].photo : "";
  const idx = photos.findIndex((p) => p.filename === chosenName);
  return withPhotoSelection(parsed, photos, idx >= 0 ? idx : 0);
}

/** 行批量解析 + photo 派生（getPosts/getPostsByAuthor/getPostsByIds/getPlazaFeed 共用） */
function parsePostRows(rows: Row[]): Post[] {
  return rows
    .map((r) => {
      const parsed = parseRow(postSchema, withId(r));
      return parsed ? withPostPhoto(r, parsed) : null;
    })
    .filter((p): p is Post => p !== null);
}

/* ---------- 论坛 / 广场 ---------- */

/**
 * 公开列表恒带的状态过滤（迁移 1793132800：status 四态，只有 published 进公开流）。
 * 为什么 PB 的 listRule 收窄了还要在应用层再过滤一道：listRule 里的
 * `authorId = @request.auth.id` 分支让**本人**能读自己的 draft/pending/removed，
 * 于是已登录用户在客户端续查时，自己的草稿和回收站帖会混进首页流。
 * 规则层管"能不能读"，应用层管"该不该出现在这个列表"——两层缺一不可。
 */
const PUBLISHED = "status='published'";

/* ---------- 分类筛选（复用 posts.tags json 列；白名单见 config.postCategories） ----------
   两种路径必须同语义，否则「离线看到的」和「联网看到的」不是同一个集合：
   - 服务端（真分页）：categoryFilter 拼 PB filter；
   - 客户端（离线/demoLocal 回落路径 + 本机副本合并）：matchCategory 逐个精确比对。
   探针实证的三条硬约束（LESSONS §八）：json 列上 `=` 恒 0 命中、裸 `~` 子串吞并
   前缀（「机甲」吃「机甲娘」）、只有 LIKE 模式带上 JSON 双引号才是元素级精确匹配。 */

/** 分类 → PB filter 片段；未选或未知 key 返回空串（调用方不入 filters 数组）。
 *  标签值恒来自 config 常量、按 key 查表取，用户输入进不了 filter 串；仍走 q()
 *  统一转义（q 会把内层双引号转成 \"，与单引号包裹写法实测等价）。 */
function categoryFilter(category?: string): string {
  const hit = postCategories.find((c) => c.key === category);
  if (!hit) return "";
  return `(${hit.tags.map((t) => `tags~${q(`"${t}"`)}`).join(" || ")})`;
}

/** 分类匹配的客户端等价（categoryFilter 的同语义实现）：标签数组里出现任一类
 *  别名即命中，**精确相等不做子串**——「机甲」不吃「机甲娘」。未选分类恒 true。 */
export function matchCategory(post: Post, category?: string): boolean {
  const hit = postCategories.find((c) => c.key === category);
  if (!hit) return true;
  const tags = post.tags ?? [];
  return hit.tags.some((t) => tags.includes(t));
}

/** 获取帖子列表；可按板块过滤（"全部"或空表示不过滤）。远程用户帖 + mock 内容帖合并（mock 垫底仅离线/本地演示放行，批次8） */
export async function getPosts(board?: string): Promise<Post[]> {
  const remote = await remoteBoot();
  let userPosts: Post[] = [];
  if (remote) {
    try {
      const filter = board && board !== "全部" ? `${PUBLISHED} && board=${q(board)}` : PUBLISHED;
      const rows = await listRows("posts", filter, "-time");
      // 批次10：读时作者覆盖（改名/换头像历史帖实时联动；失败静默保快照）
      userPosts = await overlayAuthors(parsePostRows(rows).filter((p) => !p.isAd));
    } catch { userPosts = []; }
  }
  // 批次8：mock 垫底仅离线回落/本地演示放行——生产远程只出真实帖子
  //（示例内容由 DB 种子行治理，/admin 删行即真消失，不再露出代码副本）
  const pad = !remote || demoLocal();
  const list = pad
    ? (board && board !== "全部" ? mockPosts.filter((p) => p.board === board) : mockPosts)
    : [];
  // 论坛流不输出广告帖（规范 §08.2：论坛不插商业广告；广告只属于广场）
  return result(mergeById(userPosts, list.filter((p) => !p.isAd)), remote);
}

/* ---------- 论坛列表服务端分页（批次11⑥：贴吧化真分页） ---------- */

/**
 * 排序 key → PB 服务端 sort（config.postSorts 三值；未知 key 兜底 lastReply）。
 * 三序统一 `-pinned` 前缀 = 置顶帖恒排最前（idx_posts_pinned 索引消费）。
 * newest 按显示时间 time 降序（11-19 由 created 改：与广场/最新回复同语义，
 * 真实帖优先的种子基底策略靠 time 承载；created 为 autodate 外部不可写）。
 */
const SORT_MAP: Record<string, string> = {
  lastReply: "-pinned,-lastReplyTime",
  newest: "-pinned,-time",
  hot: "-pinned,-repliesCount,-likes",
};

/** getPostsPaged 返回形状（ForumFeedLoader / 首页 RSC 首屏共用） */
export interface PostsPage {
  items: Post[];
  totalItems: number;
  page: number;
  totalPages: number;
  /** true = 服务端真分页（「加载更多」可续页）；false = 旧路径整段返回（不分页） */
  paged: boolean;
  remote: boolean;
}

/**
 * 论坛列表分页查询（批次11⑥，计划五细节落点）：
 * - 真分页路径（serverPagedForum 开 × 远程可达 × 非 demoLocal）：PB getList(page, perPage)，
 *   filter = isAd!=true（论坛流不出广告帖，规范 §08.2）+ board（"全部"/空 = 不过滤）
 *   + category（分类筛选，见 categoryFilter；空 = 不过滤）
 *   + keyword（细节②迁服务端：title~/authorName~ 模糊。**tags 维度仍不参与关键词搜索**：
 *   json 列 `~` 语义现已探针实证（LESSONS §八）——裸 `tags~"kw"` 就是子串 LIKE，技术上
 *   可加回来，但那会改变既有搜索行为（打"机"要能搜出"机甲"帖），属独立决定，本批不做；
 *   分类筛选要的是**元素级精确**，故走带引号的 `tags~'"机甲"'`，与关键词搜索不同口径）；
 *   置顶帖**不单独查询**——SORT_MAP `-pinned` 前缀保证恒拼第一页头部（与计划
 *   「单独查询拼头部」语义等价，省一次请求，置顶数超 perPage 时分页自然退化）。
 * - 回落路径（细节④离线/demoLocal、细节⑤开关关）：整段退回 getPosts(board)
 *   一次全量（含 mock 垫底门控与内部容错），keyword/分类/排序客户端做（HomeTabs 旧
 *   useMemo 同款语义），paged=false——读取教义不动。
 * - 真分页查询失败**抛错上抛**（loader ErrorBox+重试诚实展示，不静默空列表——
 *   静默空 = 假"该板块没帖子"）；调用方是 RSC 首屏时须自行 catch 降级（page.tsx）。
 * - overlayAuthors 照常应用（批次10 读时作者覆盖，每页 +1 次 users 批查，R5 已接受）。
 */
export async function getPostsPaged(
  opts: { board?: string; sort?: string; keyword?: string; essenceOnly?: boolean; category?: string; page?: number; perPage?: number } = {}
): Promise<PostsPage> {
  const { board = "", sort = "lastReply", keyword = "", essenceOnly = false, category = "", page = 1, perPage = 20 } = opts;
  const remote = await remoteBoot();
  if (!featureFlags.serverPagedForum || !remote || demoLocal()) {
    // 回落路径：整段旧语义（getPosts 内部已含 board 过滤/mock 垫底/远程失败容错）；
    // 精华与分类筛选客户端做（essence 是视图字段，mock/离线行无值 = 自然滤除；
    // 分类走 matchCategory = categoryFilter 的同语义客户端等价）
    const all = await getPosts(board);
    const base = all.filter((p) => matchCategory(p, category) && (!essenceOnly || p.essence));
    const items = sortPosts(filterByKeyword(base, keyword), sort);
    return { items, totalItems: items.length, page: 1, totalPages: 1, paged: false, remote };
  }
  const filters = [PUBLISHED, "isAd!=true"];
  if (board && board !== "全部") filters.push(`board=${q(board)}`);
  // 精华区（批次11 补充：贴吧式「只看精华」，管理员 /admin 内容巡查加精的帖）
  if (essenceOnly) filters.push("essence=true");
  const catFilter = categoryFilter(category);
  if (catFilter) filters.push(catFilter);
  const kw = keyword.trim();
  if (kw) filters.push(`(title~${q(kw)} || authorName~${q(kw)})`);
  const res = await pb()
    .collection("posts")
    .getList<Row>(page, perPage, {
      filter: filters.join(" && "),
      sort: SORT_MAP[sort] ?? SORT_MAP.lastReply,
      requestKey: rk(),
      ...(forumProjectionEnabled ? { fields: FORUM_POST_FIELDS } : {}),
    });
  const items = await overlayAuthors(
    parsePostRows(res.items),
    forumProjectionEnabled ? FORUM_USER_FIELDS : undefined
  );
  return { items, totalItems: res.totalItems, page: res.page, totalPages: res.totalPages, paged: true, remote };
}

/** 关键词过滤（回落路径用；与 HomeTabs 旧 matchKeyword 同维度：标题/作者/标签） */
export function filterByKeyword(posts: Post[], keyword: string): Post[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return posts;
  return posts.filter(
    (p) =>
      p.title?.toLowerCase().includes(kw) ||
      p.authorName?.toLowerCase().includes(kw) ||
      (p.tags ?? []).some((t) => t.toLowerCase().includes(kw))
  );
}

/**
 * 客户端排序（回落路径 + ForumFeedLoader 合并本机帖后的重排用）。
 * lastReply/newest 按时间字符串降序（旧 HomeTabs 同款）；hot 按回复数→点赞数降序
 * （服务端 `-repliesCount,-likes` 的客户端等价，批次9 repliesCount 消费点）。
 */
export function sortPosts(posts: Post[], sort: string): Post[] {
  if (sort === "hot") {
    return [...posts].sort(
      (a, b) =>
        (b.repliesCount ?? 0) - (a.repliesCount ?? 0) || (b.likes ?? 0) - (a.likes ?? 0)
    );
  }
  const key = sort === "newest" ? "time" : "lastReplyTime";
  return [...posts].sort((a, b) => ((a[key] ?? "") < (b[key] ?? "") ? 1 : -1));
}

/**
 * 广场推荐流：精选帖 + 广告位（批次5① 真实化：featured 帖远程优先 + ad_slots
 * 集合远程优先；种子内容 legacyId=mock id，mergeById 远程压 mock。批次8：
 * mock 垫底仅离线回落/本地演示放行（保离线不空窗）——生产远程只出真实行）。
 * 广告位查询内联本域——域间禁止互 import（防循环规则②），
 * 广告只随广场流消费，orgs.ts 不设独立导出。
 */
export async function getPlazaFeed(): Promise<{ posts: Post[]; ads: AdSlot[] }> {
  const mockFeed = () => ({
    posts: mockPosts.filter((p) => p.featured),
    ads: mockAdSlots,
  });
  const remote = await remoteBoot();
  if (remote) {
    let featured: Post[] = [];
    try {
      const rows = await listRows("posts", `${PUBLISHED} && featured=true`, "-time");
      featured = await overlayAuthors(parsePostRows(rows)); // 批次10 作者覆盖
    } catch { featured = []; }
    const ads = await getPlazaAds();
    // 批次8：远程模式 mock 垫底仅本地演示放行（生产广场只出真实精选帖/广告行）
    const base = demoLocal() ? mockFeed() : { posts: [], ads: [] };
    return result(
      { posts: mergeById(featured, base.posts), ads: mergeById(ads, base.ads) },
      remote
    );
  }
  return mockReturn(mockFeed());
}

/**
 * 广场广告位（批次13③ 从 getPlazaFeed 抽出独立查询——PlazaFeedLoader 真分页路径
 * 只拉一次广告，不随「加载更多」重复；getPlazaFeed 旧路径内部复用零语义变化）。
 * 广告位查询内联本域——域间禁止互 import（防循环规则②）；mock 垫底同门控。
 */
export async function getPlazaAds(): Promise<AdSlot[]> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rows = await listRows("ad_slots", "", "created");
      const ads = parseRows(adSlotSchema, rows.map(withId));
      return mergeById(ads, demoLocal() ? mockAdSlots : []);
    } catch {
      return demoLocal() ? mockAdSlots : [];
    }
  }
  return mockReturn(mockAdSlots);
}

/* ---------- 广场列表服务端分页（批次13③：ForumFeedLoader/getPostsPaged 同款范本） ---------- */

/** getPlazaFeedPaged 返回形状（PlazaFeedLoader / 首页 RSC 首屏共用；PostsPage 同构） */
export interface PlazaPage {
  items: Post[];
  totalItems: number;
  page: number;
  totalPages: number;
  /** true = 服务端真分页（「加载更多」可续页）；false = 旧路径整段返回（不分页） */
  paged: boolean;
  remote: boolean;
}

/**
 * 广场精选流分页查询（批次13③ 用户拍板 Q1：图片数据流+广场真分页都做——
 * 一次 200 行全量渲染是「页面卡顿」的另一半根因）。getPostsPaged 五细节同款：
 * - 真分页路径（serverPagedPlaza 开 × 远程 × 非 demoLocal）：filter=featured=true
 *   （与旧 getPlazaFeed 完全同口径——广场不排 isAd，广告帖 featured 时照出）
 *   + keyword 服务端 title~/authorName~（细节②同款）+ category（分类筛选，同
 *   getPostsPaged 的 categoryFilter）；sort=-time（11-19 由 -created 改：显示时间
 *   语义与论坛对齐；created 是 autodate 系统字段外部不可写，真实帖优先的种子
 *   基底策略只能靠 time 承载排序）；
 *   **注意广场叠分类很容易空**：本流已经先被 featured=true 收窄过，再加分类
 *   通常只剩个位数甚至 0 条（探针实测 6 → 1），故空态文案必须点明"精选"这一层，
 *   否则用户会以为分类筛选坏了（PlazaFeedLoader 已按此措辞）；
 * - 回落路径（离线/demoLocal/开关关）：整段退回 getPlazaFeed().posts +
 *   filterByKeyword/matchCategory 客户端过滤，paged=false——读取教义不动（细节④⑤）；
 * - 真分页查询失败**抛错上抛**（loader ErrorBox 诚实展示；RSC 首屏调用方自行
 *   catch 降级——page.tsx plazaFirstScreen try/catch，forumFirstScreen 同款）；
 * - overlayAuthors 照常（每页 +1 次 users 批查，R5 已接受）；
 * - 广告不随分页（getPlazaAds 挂载期一次，PlazaFeedLoader 消费）。
 */
export async function getPlazaFeedPaged(
  opts: { keyword?: string; category?: string; page?: number; perPage?: number } = {}
): Promise<PlazaPage> {
  const { keyword = "", category = "", page = 1, perPage = 20 } = opts;
  const remote = await remoteBoot();
  if (!featureFlags.serverPagedPlaza || !remote || demoLocal()) {
    const feed = await getPlazaFeed();
    const items = filterByKeyword(feed.posts, keyword).filter((p) => matchCategory(p, category));
    return { items, totalItems: items.length, page: 1, totalPages: 1, paged: false, remote };
  }
  const filters = [PUBLISHED, "featured=true"];
  const catFilter = categoryFilter(category);
  if (catFilter) filters.push(catFilter);
  const kw = keyword.trim();
  if (kw) filters.push(`(title~${q(kw)} || authorName~${q(kw)})`);
  const res = await pb()
    .collection("posts")
    .getList<Row>(page, perPage, {
      filter: filters.join(" && "),
      sort: "-time",
      requestKey: rk(),
    });
  const items = await overlayAuthors(parsePostRows(res.items));
  return { items, totalItems: res.totalItems, page: res.page, totalPages: res.totalPages, paged: true, remote };
}

export async function getPostById(id: string): Promise<Post | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const row = await rowByLegacyId("posts", id);
      if (row) {
        const parsed = parseRow(postSchema, withId(row));
        if (parsed) {
          // 批次9 的 authorHandle 单查富化并入批次10 overlayAuthors 统一覆盖：
          // name/avatar/handle 三件快照全取 DB 现值（失败静默保快照，名字不链）
          const [live] = await overlayAuthors([parsed]);
          return withPostPhoto(row, live ?? parsed);
        }
      }
    } catch { /* 远程查询失败 → 走本地副本/门控 mock 兜底 */ }
  }
  // 本机副本（发布/编辑写穿时同步落本地）：远程暂不可达时仍能打开自己的帖子。
  // 用 getVisibleLocalPosts 而非 getLocalPosts：已对账为失效（服务器确认无行）的副本
  // 不得在此复活详情页，否则管理员删掉的帖子仍能靠本机副本直链打开
  const local = getVisibleLocalPosts().find((p) => p.id === id);
  if (local) return result(local, remote);
  // 批次8：mock 兜底仅离线/本地演示放行；生产远程无此行 → undefined
  //（posts/[id] 页 notFound 404——示例帖删 DB 行后不再能直链打开）
  // **result 而非 mockReturn**：mockReturn 无条件 await delay(mockLatencyMs=250)，
  // 远程模式下这 250ms 是纯白等——生产实测 /posts/<不存在的id> 的 TTFB 因此是
  // 350–810ms，而 /build /cabinet /me /login 都只有 47–78ms
  return result(!remote || demoLocal() ? findPostById(id) : undefined, remote);
}

/** 按作者查帖子（官方主页展示其发布内容；广告帖保留标识） */
export async function getPostsByAuthor(authorId: string): Promise<Post[]> {
  const remote = await remoteBoot();
  let mine: Post[] = [];
  if (remote) {
    try {
      const rows = await listRows("posts", `${PUBLISHED} && authorId=${q(authorId)}`, "-created");
      mine = await overlayAuthors(parsePostRows(rows)); // 批次10 作者覆盖
    } catch { mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行（生产个人主页只列真实帖）
  return result(
    mergeById(
      mine,
      !remote || demoLocal() ? mockPosts.filter((p) => p.authorId === authorId) : []
    ),
    remote
  );
}

/* ---------- 帖子查询（我的收藏 / 我的喜欢 / 个人主页） ---------- */

/** 按 ID 批量取帖子（保持传入顺序；远程用户帖优先，其余回落 mock；查不到静默跳过） */
export async function getPostsByIds(ids: string[]): Promise<Post[]> {
  const safeIds = ids ?? [];
  const remote = await remoteBoot();
  const found = new Map<string, Post>();
  if (remote && safeIds.length) {
    try {
      const filter = `${PUBLISHED} && (${safeIds.map((id) => `legacyId=${q(id)}`).join(" || ")})`;
      const rows = await listRows("posts", filter);
      for (const p of await overlayAuthors(parsePostRows(rows))) found.set(p.id, p); // 批次10 作者覆盖
    } catch { /* 回落 mock */ }
  }
  // 批次8：per-id mock 兜底仅离线/本地演示放行；生产远程缺项静默跳过
  //（「我的收藏」引用已删示例帖时少卡不报错，与函数头注释语义一致）
  const byId = new Map(
    !remote || demoLocal() ? mockPosts.map((p) => [p.id, p] as [string, Post]) : []
  );
  const out = safeIds
    .map((id) => found.get(id) ?? byId.get(id))
    .filter((p): p is Post => Boolean(p));
  return result(out, remote);
}

/**
 * 某用户主页公开的"喜欢"列表（批次4 真实化）。
 * 远程：user_interactions(kind=like, ownerId=userId，list 规则公开，RSC 匿名可调)
 *   按 -created 取 postId 序列 → getPostsByIds 批量取帖（保持时间序）。
 *   - 本地演示的 mock 用户（u1 等，互动表无行）：保留确定性 mock 挑选垫底，
 *     演示主页不空窗（批次8：仅 demoLocal 门控放行，生产远程一律不垫）；
 *   - 真实用户：只展示真实数据（无喜欢 = 空列表，诚实展示，不掺 mock）。
 * 离线：回落 mock 挑选；远程查询失败：本地演示回落 mock，生产给空列表（批次8）。
 */
export async function getPublicLikes(userId: string): Promise<Post[]> {
  const mockPick = (): Post[] => {
    const seed = (userId ?? "").length;
    return mockPosts
      .filter((p, i) => !p.isAd && p.authorId !== userId && (i + seed) % 3 !== 0)
      .slice(0, 8);
  };
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rows = await listRows(
        "user_interactions",
        `kind=${q("like")} && ownerId=${q(userId)}`,
        "-created"
      );
      const ids = rows
        .map((r) => (typeof r.postId === "string" ? r.postId : ""))
        .filter(Boolean);
      if (demoLocal() && findUserById(userId)) {
        // 本地演示 mock 用户：真实数据（通常为空）+ mock 挑选垫底（批次8 门控）
        return mergeById(await getPostsByIds(ids), mockPick());
      }
      return ids.length ? await getPostsByIds(ids) : [];
    } catch {
      // 批次8：生产远程查询失败给空列表（诚实）；本地演示回落 mock 挑选
      return demoLocal() ? mockReturn(mockPick()) : [];
    }
  }
  return mockReturn(mockPick());
}

/* ---------- 浏览上报（批次4：views 服务端计数） ---------- */

/**
 * 上报一次浏览（PostViewTracker 在帖子详情页 useEffect 调用，fire-and-forget）。
 * - 钩子路由 POST /api/lemo/posts/view（counters.pb.js）：posts.views +1；
 * - 批次5⑥ 匿名可上报（requireAuth 已移除）：服务端防刷 = post_views 集合
 *   UNIQUE(postId,viewerKey,day) 同人同帖同日只计一次（登录=用户 id 跨设备合并，
 *   匿名=IP 键）；前端闸随之拆除——原"mock 帖跳过"（种子迁移后 p1 等都有服务端
 *   行）与"未登录跳过"（匿名正是要计数的对象）均不再成立；
 * - sessionStorage 每帖一次去重保留（第一道省流：同标签页反复进出不发请求；
 *   服务端 UNIQUE 是权威道；键容量封顶 300）；
 * - 仅本地存在、尚未写穿的帖子会 404 一次（会话内去重后不再重发，可接受）；
 * - 展示值不乐观 +1：浏览数无即时反馈需求，刷新见真值。
 */
export function recordPostView(legacyId: string): void {
  if (!legacyId || isServer()) return;
  const KEY = "lemo.viewed.v1";
  try {
    const seen = JSON.parse(window.sessionStorage.getItem(KEY) ?? "[]") as unknown;
    if (Array.isArray(seen)) {
      if (seen.includes(legacyId)) return;
      seen.push(legacyId);
      window.sessionStorage.setItem(KEY, JSON.stringify(seen.slice(-300)));
    }
  } catch {
    /* 去重不可用（隐私模式等）：继续上报，服务端 UNIQUE 兜底防重复计数 */
  }
  void (async () => {
    try {
      if (!(await remoteBoot())) return;
      await pb().send("/api/lemo/posts/view", { method: "POST", body: { legacyId } });
    } catch { /* 静默：上报失败不打扰用户 */ }
  })();
}

/* ---------- 评论 realtime（批次4） ---------- */

/**
 * 订阅某帖新评论（CommentSection 挂载期订阅，返回解除函数供卸载调用）。
 * comments list 规则公开 → 匿名也可订阅；仅远程模式有意义，mock 模式返回 noop。
 * 广播行经 commentSchema 校验 + withId（legacyId → id），坏行丢弃。
 * 去重在 UI 侧按 id：本人评论已本地 append，广播回来跳过。
 */
export async function subscribeComments(
  postId: string,
  onNew: (c: PostComment) => void,
  onDelete?: (rowId: string) => void
): Promise<() => void> {
  const noop = () => {};
  if (!(await remoteBoot()) || !postId) return noop;
  try {
    return await pb()
      .collection("comments")
      .subscribe(
        "*",
        (e) => {
          // 批次9：delete 广播实证带全量 record（含行 id，探针 2026-10-20）；
          // 级联删子行时每个子行各自广播 → UI 按 rowId 逐行移除
          if (e.action === "delete") {
            const rowId = (e.record as { id?: string } | undefined)?.id ?? "";
            if (onDelete && rowId) onDelete(rowId);
            return;
          }
          if (e.action !== "create") return;
          const raw = e.record as unknown as Row;
          const parsed = parseRow(commentSchema, withId(raw));
          if (parsed && parsed.postId === postId) {
            onNew({ ...parsed, rowId: typeof raw.id === "string" ? raw.id : "" });
          }
        },
        { filter: `postId=${q(postId)}`, requestKey: rk() }
      );
  } catch {
    return noop; // 订阅失败：页面仍显示已拉取的评论，只是无实时更新
  }
}

/* ---------- 本地发布（发布 → 本地立即可见 + 写穿服务器 → 首页合并展示） ---------- */

/** 读取本机发布的帖子副本（仅客户端有值；SSR 返回空数组） */
export function getLocalPosts(): Post[] {
  return storageGet<Post[]>(storageKeys.localPosts, []);
}

/* ---------- 本机副本对账（管理员删帖后首页残留修复） ----------
   缺陷形态：管理员删帖走 admin.deleteAnyPost = 服务器硬删，碰不到作者浏览器里的
   本机副本；而副本是被无条件前置合并进首页流的（ForumFeedLoader/PlazaFeedLoader），
   于是作者首页永远挂着一张点进去 404 的卡（副本只有作者本人在同一浏览器自删才清）。
   对账 = 远程可达时批量核对服务器是否仍有该行，把「已写穿却查无行」的记为失效。
   两条安全边界：
   ① **只隐藏不删除**——万一误判，内容还在 localPosts 里，没被销毁；
   ② **离线暂存豁免**——publishPost 的 mode="local" 回落路径写下的副本同样「查无行」，
      但那是用户唯一的一份内容，靠 pendingLocalPosts 白名单排除在失效判定之外。 */

/** 从未写穿服务器的本机帖 id（离线/网络级失败回落路径登记） */
function getPendingLocalPostIds(): string[] {
  return storageGet<string[]>(storageKeys.pendingLocalPosts, []);
}

/** 登记「这条副本还没上服务器」——对账时不得判其失效 */
function markLocalPostPending(id: string): void {
  if (!id) return;
  const list = getPendingLocalPostIds();
  if (!list.includes(id)) storageSet(storageKeys.pendingLocalPosts, [...list, id]);
}

/** 撤销登记（远程行已确证存在：补传成功 / 编辑写穿 / 对账查到活行） */
function unmarkLocalPostPending(ids: string[]): void {
  if (!ids.length) return;
  const drop = new Set(ids);
  const next = getPendingLocalPostIds().filter((x) => !drop.has(x));
  storageSet(storageKeys.pendingLocalPosts, next);
}

/**
 * 对账本机副本：返回「不该再出现在公开流里」的失效 id 列表——服务器查无行，
 * 或行还在但状态已不是 published（退回草稿箱 / 移入回收站 / 待审）。
 * 远程不可达/查询失败返回 null（= 本次未对账，维持现状，绝不在拿不到服务器真相时
 * 隐藏用户内容）。分批 25 条一次 OR 查询（取 legacyId,status + 三个权威计数列），
 * 避免副本多时 filter 串过长；活行顺带回刷副本计数（见函数内注释）。
 */
export async function reconcileLocalPosts(): Promise<string[] | null> {
  const all = getLocalPosts();
  if (!all.length) return null;
  if (!(await remoteBoot())) return null;
  const pending = new Set(getPendingLocalPostIds());
  try {
    const alive = new Set<string>();
    const liveRows = new Map<string, Row>();
    for (let i = 0; i < all.length; i += 25) {
      const chunk = all.slice(i, i + 25);
      const res = await pb().collection("posts").getList<Row>(1, chunk.length, {
        filter: chunk.map((p) => `legacyId=${q(p.id)}`).join("||"),
        // id/系统列必请求：PB fields 投影不自动带 id，getURL 缺 id 回空串 →
        // 派生 url 全空且回刷会把副本好 url 覆写成空（2026-11-24 实测）
        fields: "id,legacyId,status,likes,views,repliesCount,collectionId,collectionName,photo,covers",
        requestKey: rk(),
      });
      // 「活着」= 行在**且**仍是 published。被退回草稿箱 / 移入回收站 / 待审的帖子行还在，
      // 但对公开首页流而言与"查无行"同义——不看 status 就会把管理员刚退回的稿件
      // 继续挂在作者自己的首页上（迁移 1793132800 引入状态机后必须补这一层）
      for (const r of res.items) {
        if (typeof r.legacyId !== "string") continue;
        const st = typeof r.status === "string" && r.status ? r.status : "published";
        if (st === "published") {
          alive.add(r.legacyId);
          liveRows.set(r.legacyId, r);
        }
      }
    }
    // 计数回刷（2026-11-20 帖内外点赞数不一致根因②）：副本是发布时刻的快照
    // （likes/views=0），首页合并去重保留靠前者 → 服务端真值被丢弃。对账既然
    // 已查到活行，顺带把三个服务端权威计数写回副本。
    // 封面回刷（2026-11-24 王睿手机报障根因③）：副本 covers 只有 gradient+photo 文件名、
    // 无读取端派生 url → 合并保留靠前者时首页卡落渐变占位（详情 remote-first 正常）。
    // 活行经 withPostPhoto 现派生三档直链回刷副本（顺带联动服务端改封面/多图）。
    // 写回时重读当前存储按 id 合并：对账有网络窗口，期间用户可能新发帖/编辑，
    // 用开头快照整表覆写会吞掉这些写入
    const patches = new Map<string, Partial<Post>>();
    for (const p of all) {
      const r = liveRows.get(p.id);
      if (!r) continue;
      const patch: Partial<Post> = {};
      const likes = typeof r.likes === "number" ? r.likes : p.likes;
      const views = typeof r.views === "number" ? r.views : p.views;
      const repliesCount = typeof r.repliesCount === "number" ? r.repliesCount : p.repliesCount;
      if (likes !== p.likes || views !== p.views || repliesCount !== p.repliesCount) {
        Object.assign(patch, { likes, views, repliesCount });
      }
      const refreshed = withPostPhoto(r, p);
      // 派生 url 为空（投影缺列等量具故障）绝不回刷——宁保副本旧值不覆空
      if (refreshed.photos?.length && refreshed.covers?.[0]?.url && JSON.stringify(refreshed.covers) !== JSON.stringify(p.covers)) {
        Object.assign(patch, {
          covers: refreshed.covers,
          photos: refreshed.photos,
          photoFull: refreshed.photoFull,
          photoLg: refreshed.photoLg,
        });
      }
      if (Object.keys(patch).length) patches.set(p.id, patch);
    }
    if (patches.size) {
      storageSet(
        storageKeys.localPosts,
        getLocalPosts().map((p) => (patches.has(p.id) ? { ...p, ...patches.get(p.id) } : p))
      );
    }
    // 服务器有行 = 已写穿，从豁免名单摘掉（否则该帖日后被删会漏判、残留复现）
    unmarkLocalPostPending([...alive]);
    const stale = all.map((p) => p.id).filter((id) => !alive.has(id) && !pending.has(id));
    storageSet(storageKeys.staleLocalPosts, stale);
    return stale;
  } catch {
    return null;
  }
}

/** 首页流合并用的本机副本：剔除已对账为失效的（服务器查无行，或状态已非 published） */
export function getVisibleLocalPosts(): Post[] {
  const all = getLocalPosts();
  const stale = storageGet<string[]>(storageKeys.staleLocalPosts, []);
  if (!stale.length) return all;
  const drop = new Set(stale);
  return all.filter((p) => !drop.has(p.id));
}

/**
 * 保存一条发布的帖子：本地置顶插入（立即可见），同时写穿服务器
 * （legacyId=客户端 id，两端同 id，首页合并时按 id 去重）。
 * 图片上传**不在这里**：publishPost 负责 await 上传并把结果折进 finalPost 再落副本
 * （离线/失败时 File 无处可存，诚实提示由发布页承担）。本函数只做文本行的
 * 「本地落盘 + 远程写穿」——离线时 remoteBoot 早退，本地副本仍保证演示闭环。
 */
export function addLocalPost(post: Post): boolean {
  if (!post?.id) return false;
  const all = getLocalPosts();
  const ok = storageSet(storageKeys.localPosts, [post, ...all]);
  void (async () => {
    if (!(await remoteBoot())) return;
    try {
      const existing = await rowByLegacyId("posts", post.id);
      if (!existing) await pb().collection("posts").create<{ id: string }>(serializeNewPost(post));
      unmarkLocalPostPending([post.id]); // 远程行已确证存在 → 撤销离线豁免
    } catch { /* 弱网静默：本地副本仍保证演示闭环 */ }
  })();
  return ok;
}

/**
 * 发布新帖（批次6②：敏感词服务端拒绝可见化，发布页新建分支专用）。
 * 与 addLocalPost（fire-and-forget）的关键差异：远程可达时 **await 远程创建**——
 * moderation 钩子的 400（"内容包含违规词「X」"）与规则拒绝会原样抛给 UI，
 * 且**不落本地副本**（否则用户见"发布成功"、服务器却无此帖 = 假成功真丢失）。
 * - 远程不可达（离线模式）→ 本地优先（演示闭环不变，addLocalPost 原语义）；
 * - 远程可达但网络级失败（断连/超时，非 HTTP 状态错）→ 回落本地优先 + mode="local"，
 *   UI 提示"暂存本机"（弱网不丢内容，§09.2）。
 * 远程创建成功后仍落一份本地副本：首页流 localPosts 置顶语义不变；写穿按
 * legacyId 找到既有行即跳过创建、照片不再传，不会重复建/重复上传。
 *
 * 批次14（多图，迁移 1793400000 posts.photo maxSelect=9）：`photos`=待上传文件数组，
 * `coverIndex`=选中封面在上传结果里的索引（<0 = 用户选预设渐变当封面，图只进正文）。
 * 三步写：① JSON 建行 → ② uploadPhotoMulti（同键多 append，P-I4.1 九图一次 200 实证）
 * → ③ 把 `covers[0].photo`（选中键，入库）剥 url 后 PATCH 回 json 列。
 * 第③步失败不阻断发布，但**必须如实上报**（coverPersisted=false）——上传与回写都在
 * 内部 catch 降级，外面看到的仍是 mode="remote"；调用方只有拿返回值才能分辨
 * 「全成了」和「文字发了、图没上」，否则就会替失败弹成功提示。
 * ⚠️ 离线/网络级失败回落本地时 File 会丢——mode="local" + photosRequested 让发布页
 *   **当场诚实告知**，不静默假装存好了。
 */
export async function publishPost(
  post: Post,
  photos?: File[] | null,
  coverIndex = 0
): Promise<{
  mode: "remote" | "local";
  /** 用户选了多少张（落本机时一张都不在） */
  photosRequested: number;
  /** 服务端实际存下多少张（上传整体失败=0；超上限静默截断时 < requested） */
  photosUploaded: number;
  /** 选中封面 filename 是否已写进 covers json 列（无需写= true） */
  coverPersisted: boolean;
}> {
  const files = (photos ?? []).filter((f): f is File => Boolean(f));
  if (!(await remoteBoot())) {
    // 离线回落：服务器查无此行是「还没传上去」而非「已被删除」，先登记豁免，
    // 否则下次首页对账会把用户唯一的一份内容判为失效隐藏掉
    markLocalPostPending(post.id);
    if (!addLocalPost(post)) throw new Error("本机存储失败（隐私模式？），内容未保存");
    return { mode: "local", photosRequested: files.length, photosUploaded: 0, coverPersisted: false };
  }
  try {
    const created = await pb()
      .collection("posts")
      .create<Row & { id: string }>(serializeNewPost(post));
    unmarkLocalPostPending([post.id]); // 远程行已建成 → 撤销可能存在的离线豁免
    let finalPost = post;
    let photosUploaded = 0;
    let coverPersisted = true; // 无选中键要落库时视为已满足
    if (files.length) {
      const uploaded = await uploadPhotoMulti("posts", created.id, files);
      if (uploaded && uploaded.photos.length) {
        photosUploaded = uploaded.photos.length;
        finalPost = withPhotoSelection(post, uploaded.photos, coverIndex);
        if (finalPost.covers?.[0]?.photo) {
          // 选中键落库（url 是派生值，coversForStore 剥掉）
          try {
            await pb()
              .collection("posts")
              .update(created.id, { covers: coversForStore(finalPost.covers) }, { requestKey: rk() });
          } catch { coverPersisted = false; } // 不阻断发布，但调用方要能如实告知
        }
      }
    }
    addLocalPost(finalPost); // 本地置顶副本（写穿发现既有行即跳过；存储失败可容忍——服务器已是真相源）
    return { mode: "remote", photosRequested: files.length, photosUploaded, coverPersisted };
  } catch (err) {
    // HTTP 明确拒绝（敏感词 400 / 规则 403 等）→ 原样上抛
    //（ClientResponseError.message = 服务端中文消息，发布页 catch 直接 toast；表单内容保留）
    if (typeof (err as { status?: number }).status === "number") throw err;
    // 网络级失败 → 回落本地优先，内容不丢（同离线分支：登记豁免防对账误隐藏）
    markLocalPostPending(post.id);
    if (!addLocalPost(post)) throw new Error("本机存储失败（隐私模式？），内容未保存");
    return { mode: "local", photosRequested: files.length, photosUploaded: 0, coverPersisted: false };
  }
}

/* ---------- 帖子编辑 / 删除（批次3：本人帖子的服务端权威操作） ---------- */
/* 门控设计（PostManage.tsx）：isRemote && post.authorId === user.id && !isAd。
   为什么离线 mock 内容不开放改删：RSC 服务端读不到 localStorage，墓碑过滤在
   服务端渲染的首页流/详情页全部失效（删了刷新又出现），故编辑/删除只对
   服务器上的真实帖子开放，远程写失败即抛错（不静默假成功，同 addComment）。 */

/**
 * 保存（更新）帖子：远程按 legacyId upsert（updateRule authorId=@request.auth.id，
 * 非本人 404 抛错）；成功后本地副本同步 upsert（首页流 dedupe 本地优先，立即反映编辑）。
 * 离线直接抛错——编辑入口本就仅在远程模式渲染，此处是兜底。
 *
 * 批次14（多图）：图片编辑参数从 `(photo: File, clearPhoto: boolean)` 换成
 * `(edit: PhotoEdit, coverIndex)`，与 saveOwnedModel 同一套契约：
 *   - edit=null（没动图）→ 不发文件键，PB 文件集不变（P-I3.a）；正文里带来的
 *     `covers[0].photo` 选中键随 body 一起写（在同一种既有图之间换封面就走这条，零上传）；
 *   - 有新增 → core.applyPhotoEdit 走 kept fetch-blob 重传 + add 合并单 PATCH
 *     （P-I3.b REPLACE 语义下唯一可靠加法）；**重传会重命名 kept 文件**（P-I3e），
 *     所以选中键必须按响应行重新折算，不能沿用前端旧 filename；
 *   - 纯删除 → `photo-` 文本值逐张（P-I3c3）；旧 `{photo:null}` 的"改用预设"语义
 *     由"remove 掉全部既有图"自然覆盖，不再单列参数；
 *   - applyPhotoEdit 返回 null（kept 拉取失败/弱网）→ 正文已保存、图片编辑未生效：
 *     不抛错连累正文，但必须如实上报（photosApplied=false）——否则 UI 会对着
 *     「图根本没删掉/没传上」弹「帖子已更新」。
 * 任何一次「服务端最终图集」确定后，若选中键与库里现值不一致（或该清掉却还留着），
 * 追加一次 covers json 列 PATCH（剥 url 入库）；回写失败不阻断保存，但同样计入
 * photosApplied=false（下次读取会回落到首图，用户需要被告知）。
 */
export async function savePost(
  post: Post,
  edit?: PhotoEdit | null,
  coverIndex?: number | null
): Promise<{ ok: boolean; photosApplied: boolean }> {
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法保存帖子，请检查网络后重试");
  }
  const existing = await rowByLegacyId("posts", post.id);
  let rowId = "";
  if (existing) {
    // 批次4：likes/views 是服务端权威字段（interactions.pb.js/counters.pb.js 钩子计数），
    // 编辑回写必须剥离，防客户端陈旧快照把真实计数覆盖回去（创建路径保留：新帖从 0 起）。
    const { likes: _likes, views: _views, ...body } = serializePost(post);
    await pb().collection("posts").update(existing.id, body);
    rowId = existing.id;
  } else {
    const created = await pb().collection("posts").create<{ id: string }>(serializeNewPost(post));
    rowId = created.id;
  }
  unmarkLocalPostPending([post.id]); // upsert 成功 = 服务器确有此行，撤销离线豁免

  let saved = post;
  let photosApplied = true; // edit=null 或无需落盘时恒真
  /* 没动文件、只在既有图集里换封面：也要把选中 url 折算进返回值与本地副本——
     否则副本停在渐变底，回首页要等下次拉服务端才显出新封面（选中键本身随 body 已入库） */
  if (!(edit && (edit.add.length || edit.remove.length)) && post.photos?.length) {
    const idx =
      coverIndex != null && coverIndex >= 0
        ? Math.min(coverIndex, post.photos.length - 1)
        : post.photos.findIndex((p) => p.filename === post.covers?.[0]?.photo);
    saved = withPhotoSelection(post, post.photos, idx);
  }
  if (edit && (edit.add.length || edit.remove.length) && rowId) {
    const updated = await applyPhotoEdit("posts", rowId, edit);
    if (updated) {
      const photos = derivePhotoList(updated);
      const prevKey = post.covers?.[0]?.photo;
      const chosen =
        coverIndex != null && coverIndex >= 0 && photos.length
          ? photos[Math.min(coverIndex, photos.length - 1)]
          : photos.find((p) => p.filename === prevKey) ?? null;
      saved = chosen
        ? withPhotoSelection(post, photos, photos.indexOf(chosen))
        : {
            ...post,
            photos: photos.length ? photos : undefined,
            covers: clearCoverSelection(post.covers),
          };
      // 选中键要落库的两种情形：换了新键 / 旧键该清掉（改回预设或图全删）
      if (chosen ? chosen.filename !== prevKey : Boolean(prevKey)) {
        try {
          await pb()
            .collection("posts")
            .update(rowId, { covers: coversForStore(saved.covers) }, { requestKey: rk() });
        } catch {
          photosApplied = false; // 选中键没落库 → 下次读取回落到首图，需告知
        }
      }
    } else {
      photosApplied = false; // 文件字段没改成功（正文已保存）
    }
  }
  const all = getLocalPosts();
  storageSet(storageKeys.localPosts, [saved, ...all.filter((p) => p.id !== post.id)]);
  return { ok: true, photosApplied };
}

/**
 * 删除帖子：远程按 legacyId 定位后删除（deleteRule 隔离，非本人 404 抛错 → UI 提示）；
 * 无远程行视为已删（幂等）。成功后清理本地副本（防离线兜底路径复活）。
 */
export async function deletePost(id: string): Promise<{ ok: boolean }> {
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法删除帖子，请检查网络后重试");
  }
  const existing = await rowByLegacyId("posts", id);
  if (existing) await pb().collection("posts").delete(existing.id);
  const all = getLocalPosts();
  storageSet(storageKeys.localPosts, all.filter((p) => p.id !== id));
  return { ok: true };
}

/* ---------- 帖子生命周期·作者侧（迁移 1793132800：退回草稿箱 → 重新发布待审） ----------
   管理员侧的处置动作（退回 / 移入回收站 / 恢复 / 放行 / 彻底删除）在 api/admin.ts。
   这里只有作者能做的两件事：读自己的稿件、把草稿提交复审。 */

/**
 * 我的稿件（按状态取）：`draft` = 被管理员退回的草稿，`pending` = 已提交待审。
 * 只有本人读得到（listRule 的 authorId 分支）；远程不可达返回**空数组**——
 * 草稿箱是服务器权威数据，离线时不拿本机副本冒充（副本没有状态机语义，
 * 冒充会显示出一堆实际已被处置的帖子）。
 */
export async function getMyPostsByStatus(status: "draft" | "pending"): Promise<Post[]> {
  if (!(await remoteBoot())) return [];
  try {
    const rows = await listRows("posts", `status=${q(status)}`, "-updated");
    return await overlayAuthors(parsePostRows(rows));
  } catch {
    return [];
  }
}

/**
 * 重新发布草稿：`draft` → `pending`（**不是**直接 published——用户定调：重发进待审队列）。
 * 越权面由服务端兜底：moderation.pb.js R6 只放行作者本人这一个转移，其余 status 改写
 * 一律还原原值，所以前端即使被篡改也跳不过复审。
 * 状态不符不抛错、返回 error 文案（UI 直接 toast），因为「已在审核中」是正常并发态而非故障。
 */
export async function republishDraft(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await remoteBoot())) return { ok: false, error: "离线模式无法重新发布，请检查网络后重试" };
  const existing = await rowByLegacyId("posts", id);
  if (!existing) return { ok: false, error: "稿件不存在或已被彻底删除" };
  const st = typeof existing.status === "string" ? existing.status : "";
  if (st === "pending") return { ok: false, error: "已在审核中，无需重复提交" };
  if (st !== "draft") return { ok: false, error: "当前状态不允许重新发布" };
  await pb().collection("posts").update(existing.id, { status: "pending" }, { requestKey: rk() });
  return { ok: true };
}

/* ---------- 发帖自动草稿（批次14：不明原因退出兜底，用户定调「本机快照 + 服务器草稿双写」） ----------
   两层兜底各防各的事故：
   - **本机快照**（防抖 1.5s 写）防「打字打到一半就没了」——崩溃/杀进程时 pagehide
     经常不触发，只有边写边存才兜得住；图片刻意不进（见 types.ts PostDraftSnapshot）。
   - **服务器草稿行**（防抖 20s upsert，status=draft）防「换设备/清了缓存」，并让
     内容真的出现在草稿箱里；它是尽力而为的第二层，失败只降级成「仅存本机」。
   总开关 featureFlags.postDraftAutosave=false → 两层全部停写，读也读不到。 */

/** 本机快照完整键（按 uid 分键，换账号不串味） */
function postDraftKey(ownerId: string): string {
  return `${storageKeys.postDraftPrefix}${ownerId}`;
}

/**
 * 自动草稿用的身份（发布页与草稿箱必须算出同一个值）。
 * 持久化会话 id 优先——`currentOwnerId()` 在 `pb()` 尚未被调用过时只会给出演示
 * 兜底 id，那样发布页把草稿存进 A 键、草稿箱去读 B 键，用户看到的就是一条
 * "明明写了却没存下来"的草稿（本函数存在的唯一理由）。
 */
export function postDraftOwnerId(): string {
  return persistedUserId() ?? currentOwnerId();
}

/** 读本机快照：字段一律防御性收窄（草稿箱表单草稿同款），坏数据按无草稿处理；
 *  标题与正文都空 = 没什么可恢复的，直接当没有（否则空壳提示会一直挂着） */
export function readPostDraft(ownerId: string): PostDraftSnapshot | null {
  if (!ownerId || !featureFlags.postDraftAutosave) return null;
  const raw = storageGet<Record<string, unknown> | null>(postDraftKey(ownerId), null);
  if (!raw || typeof raw !== "object") return null;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const legacyId = text(raw.legacyId);
  const title = text(raw.title);
  const content = text(raw.content);
  if (!legacyId || (!title.trim() && !content.trim())) return null;
  const coverIdx = typeof raw.coverIdx === "number" ? Math.trunc(raw.coverIdx) : 0;
  return {
    legacyId,
    title,
    content,
    dest: text(raw.dest) || "发现",
    category: text(raw.category),
    coverIdx: coverIdx >= 0 ? coverIdx : 0,
    savedAt: text(raw.savedAt),
    serverDraft: raw.serverDraft === true,
  };
}

/** 写本机快照（存储失败=隐私模式/配额满，静默——服务器草稿层照常尽力） */
export function writePostDraft(ownerId: string, snap: PostDraftSnapshot): void {
  if (!ownerId || !featureFlags.postDraftAutosave) return;
  storageSet(postDraftKey(ownerId), snap);
}

/** 清本机快照（提交成功、或用户主动「丢弃草稿」时） */
export function clearPostDraft(ownerId: string): void {
  if (!ownerId) return;
  storageRemove(postDraftKey(ownerId));
}

/**
 * 把当前填写内容落成**服务器草稿行**（status=draft，只有作者读得到）。三条语义
 * 都是「不破坏既有状态」的守门：
 * - 查无行 → 建行（serializeDraftPost；敏感词会被 moderation 的 create 钩子 400 拒掉，
 *   返回 error 交调用方降级到「仅本机」，**不重试**——自动保存刷屏比丢一轮更糟）；
 * - 已有行且 status=draft → 只更新正文列（serializePost 白名单不含 status/计数，
 *   这次写入既不可能把草稿推上公开、也不可能把它送进审核）；
 * - 已有行但状态不是 draft（published/pending/removed）→ **整笔跳过**：编辑一篇
 *   已发布的帖子时，半截内容绝不能被自动写进线上帖（那等于把草稿公开）。
 * 离线/游客返回 ok:false——本机快照才是兜底，本函数是第二层。
 */
export async function saveDraftPost(post: Post): Promise<{ ok: boolean; error?: string }> {
  if (!featureFlags.postDraftAutosave) return { ok: false, error: "自动草稿已关闭" };
  if (!(await remoteBoot())) return { ok: false, error: "服务器暂不可达" };
  try {
    const existing = await rowByLegacyId("posts", post.id);
    if (existing) {
      const st = typeof existing.status === "string" ? existing.status : "";
      if (st !== "draft") return { ok: false, error: "目标不是草稿，未写入服务器" };
      // 计数同 savePost 剥离：likes/views 是服务端权威（自动草稿不该带陈旧快照回写）
      const { likes: _likes, views: _views, ...body } = serializePost(post);
      await pb().collection("posts").update(existing.id, body, { requestKey: rk() });
      return { ok: true };
    }
    await pb().collection("posts").create(serializeDraftPost(post), { requestKey: rk() });
    return { ok: true };
  } catch (err) {
    const status = typeof (err as { status?: number }).status === "number" ? (err as { status: number }).status : 0;
    const raw = err instanceof Error && err.message ? err.message : "";
    // 会话失效时 PB 只回英文 "Failed to create record."——原样抛给用户没有信息量，
    // 翻译成真实后果（草稿没上服务器、只有本机那份）；敏感词那类服务端中文消息照原样给
    return {
      ok: false,
      error: status === 400 && raw ? raw : status === 401 ? "登录状态已失效" : raw || "服务器未接受这条草稿",
    };
  }
}

/** 服务器上是否确有这条草稿（发布页恢复时决定「本机回填」还是「切编辑态」）。
 *  游客/他人读到的是 200-空 → false，不会把一个不存在的编辑目标塞进 URL */
export async function isDraftOnServer(legacyId: string): Promise<boolean> {
  if (!legacyId || !featureFlags.postDraftAutosave) return false;
  if (!(await remoteBoot())) return false;
  try {
    const row = await rowByLegacyId("posts", legacyId);
    if (!row) return false;
    return typeof row.status === "string" ? row.status === "draft" : false;
  } catch {
    return false;
  }
}

/** 发布成功后清理影子草稿行（作者自删=硬删，与草稿箱「删除」同一条路）。
 *  失败静默：最坏是草稿箱里多留一条内容相同的「未提交」，用户能自己删——反过来
 *  （先删后发）一旦发布被敏感词拦下，就把用户唯一的草稿整个丢了。 */
export async function dropServerDraft(legacyId: string): Promise<void> {
  if (!legacyId) return;
  try {
    await deletePost(legacyId);
  } catch { /* 静默：影子草稿滞留不影响新帖已发布 */ }
}

/* ---------- 评论（批次3：独立 comments 集合，详情页评论解禁） ---------- */
/* 为什么独立集合而非内嵌 posts.comments JSON：内嵌无法单条增删改、无法做作者级
   权限隔离、写入要整帖 PATCH（并发覆盖）。独立集合每条评论一行，按 postId 查、
   按 authorId 隔离改删（服务端规则 authorId=@request.auth.id）。 */

/**
 * 取某帖全部评论（独立集合，按创建时间升序）。离线/本地演示回落内嵌 mock 评论
 * （旧演示内容仍可见，批次8 门控）；生产远程查询失败给空列表诚实展示。
 * 坏行由 parseRows 丢弃，不整页崩。
 */
export async function getComments(postId: string): Promise<PostComment[]> {
  const remote = await remoteBoot();
  if (!remote) return mockReturn(findPostById(postId)?.comments ?? []);
  try {
    const rows = await listRows("comments", `postId=${q(postId)}`, "created");
    // 批次9：rowId 影子字段（PB 行 id）从原始行取——withId 会把 id 覆盖成 legacyId，
    // 行 id 必须在覆盖前捕获（realtime delete 广播按行 id 移除）
    const out: PostComment[] = [];
    for (const r of rows) {
      const parsed = parseRow(commentSchema, withId(r));
      if (parsed) out.push({ ...parsed, rowId: typeof r.id === "string" ? r.id : "" });
    }
    // 批次10：读时作者覆盖——楼层区改名/换头像实时联动（realtime 新行是刚写的
    // 快照=现值，无需覆盖；下次整页加载自然刷新）
    return overlayAuthors(out);
  } catch {
    // 批次8：生产远程查询失败给空列表（诚实）；本地演示回落 mock 内嵌评论
    return demoLocal() ? (findPostById(postId)?.comments ?? []) : [];
  }
}

/**
 * 发表评论：写穿服务器（评论天然是服务端内容，离线不落本地）。authorId 由
 * serializeComment 盖当前会话身份；createRule 要求登录，未登录/离线会抛错由 UI 提示。
 * 返回含 authorId 的新评论（UI 据此判定本人可删）。
 */
export async function addComment(input: {
  postId: string;
  text: string;
  authorName: string;
  authorAvatar?: CoverStyle;
  /** 批次9：父楼层 legacyId（楼中楼；空/缺省 = 顶层楼层） */
  parentId?: string;
  /** 批次9：楼中楼内被回复者 handle（「回复 @x：」前缀） */
  replyToHandle?: string;
}): Promise<PostComment> {
  const comment = {
    id: uid("cmt"),
    postId: input.postId,
    authorName: input.authorName,
    authorAvatar: input.authorAvatar,
    text: input.text,
    time: new Date().toISOString(),
    parentId: input.parentId ?? "",
    replyToHandle: input.replyToHandle ?? "",
    // 作者 handle 快照：本地 append 立即可链（serializeComment 同款缺省会话 handle）
    authorHandle: sessionHandle() ?? "",
  };
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法发表评论，请检查网络后重试");
  }
  // 批次9：create 返回的行 id 塞 rowId——否则本人行在本设备 realtime delete 广播
  // 按 rowId 匹配不到（本人删除/级联仍走本地 id 路径，不受影响）
  const row = await pb().collection("comments").create<{ id: string }>(serializeComment(comment));
  return { ...comment, authorId: currentOwnerId(), rowId: row?.id ?? "" };
}

/** 删除评论（仅作者本人；服务端按 authorId 隔离，非本人 404）。返回是否删除成功。 */
export async function deleteComment(commentId: string): Promise<boolean> {
  if (!(await remoteBoot())) return false;
  const existing = await rowByLegacyId("comments", commentId);
  if (!existing) return false;
  try {
    await pb().collection("comments").delete(existing.id);
    return true;
  } catch {
    return false; // 非作者/弱网：静默失败，UI 保留原评论
  }
}
