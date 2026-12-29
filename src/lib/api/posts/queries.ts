import { contentGroups } from "../../kitQuery";
import { rankMatches } from "../../searchRank";
import { searchPage } from "../searchPage";
import { hasTraits, searchGroups, pbGroups } from "../../searchTerms";
import { apiConfig, featureFlags, internationalEdition, postCategories } from "../../config";
import {
  demoLocal,
  isIntentionalMock,
  listPage,
  listRows,
  mergeById,
  mockReturn,
  overlayAuthors,
  q,
  remoteBoot,
  result,
  rk,
  rowByLegacyId,
  withId,
} from "../core";
import type { AdSlot, Post } from "../../types";
import { parsePostRows, withPostPhoto } from "./photos";
import { mockAdSlots, findPostById, mockPosts } from "../../mock/posts";
import { findUserById } from "../../mock/users";
import { isServer, pb, sessionUserId } from "../../pocketbase";
import type { Row } from "../core";
import { FEED_POST_FIELDS, FORUM_POST_FIELDS, FORUM_USER_FIELDS, forumProjectionEnabled } from "../../forumProjection";
import { adSlotSchema, parseRow, parseRows, postSchema } from "../../schemas";
import { getVisibleLocalPosts } from "./local";
import { plazaScope, pocketBasePostReader, type ForumQuery, type PlazaQuery } from "./postPage";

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
 *  统一转义（q 会把内层双引号转成 \"，与单引号包裹写法实测等价）。
 *
 *  「其他」是兜底分类（config 里 tags 为空）：拼成**排除其他所有分类标签**的合取式。
 *  json 列上 `tags!~'"机甲"'` 是元素级否定（本地 PB 实测：21 篇 → 19 篇），
 *  未打标签的帖自然落进来。 */
function categoryFilter(category?: string): string {
  const hit = postCategories.find((c) => c.key === category);
  if (!hit) return "";
  const tags = [...hit.tags];
  if (tags.length === 0) {
    const others = postCategories.filter((c) => c.key !== hit.key).flatMap((c) => [...c.tags]);
    return `(${others.map((t) => `tags!~${q(`"${t}"`)}`).join(" && ")})`;
  }
  return `(${tags.map((t) => `tags~${q(`"${t}"`)}`).join(" || ")})`;
}

/** 首页各笔记频道通用的服务端筛选条件。 */
export function postFeedFilters(keyword: string, category: string): string[] {
  const filters = [];
  const catFilter = categoryFilter(category);
  if (catFilter) filters.push(catFilter);
  const kw = keyword.trim();
  if (kw && hasTraits(searchGroups(kw))) filters.push(buildSearchPostFilter(kw));
  else if (kw) filters.push(`(title~${q(kw)} || authorName~${q(kw)})`);
  return filters;
}

/** 分类匹配的客户端等价（categoryFilter 的同语义实现）：标签数组里出现任一类
 *  别名即命中，**精确相等不做子串**——「机甲」不吃「机甲娘」。未选分类恒 true。
 *  tags 为空的「其他」取反：任何别的分类都没命中才算它。 */
export function matchCategory(post: Post, category?: string): boolean {
  const hit = postCategories.find((c) => c.key === category);
  if (!hit) return true;
  const tags = post.tags ?? [];
  if (hit.tags.length === 0) {
    return !postCategories
      .filter((c) => c.key !== hit.key)
      .some((c) => c.tags.some((t) => tags.includes(t)));
  }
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

const readPostPage = pocketBasePostReader({
  list: (page, perPage, options) => listPage("posts", page, perPage, options),
  quote: value => q(value),
  feedFilters: postFeedFilters,
  fields: forumProjectionEnabled ? { forum: FORUM_POST_FIELDS, plaza: FEED_POST_FIELDS } : undefined,
});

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
 *   filter = isAd=false（论坛流不出广告帖，规范 §08.2）+ board（"全部"/空 = 不过滤）
 *   + category（分类筛选，见 categoryFilter；空 = 不过滤）
 *   + keyword（普通词按标题/作者，知识库特征词同时查摘要和复合话题，分类筛选仍按完整标签）；
 *   置顶帖**不单独查询**——论坛读取器的 `-pinned` 前缀保证恒拼第一页头部（与计划
 *   「单独查询拼头部」语义等价，省一次请求，置顶数超 perPage 时分页自然退化）。
 * - 回落路径（细节④离线/demoLocal、细节⑤开关关）：整段退回 getPosts(board)
 *   一次全量（含 mock 垫底门控与内部容错），keyword/分类/排序客户端做（HomeTabs 旧
 *   useMemo 同款语义），paged=false——读取教义不动。
 * - 真分页查询失败**抛错上抛**（loader ErrorBox+重试诚实展示，不静默空列表——
 *   静默空 = 假"该板块没帖子"）；调用方是 RSC 首屏时须自行 catch 降级（page.tsx）。
 * - overlayAuthors 照常应用（批次10 读时作者覆盖，每页 +1 次 users 批查，R5 已接受）。
 */
export async function getPostsPaged(
  opts: Partial<ForumQuery> = {}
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
  const res = await readPostPage({ channel: "forum", board, sort, keyword, essenceOnly, category, page, perPage });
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
  const groups = searchGroups(kw);
  if (hasTraits(groups)) return posts.filter(post => matchSearchPost(post, kw, groups));
  return posts.filter(
    (p) =>
      p.title?.toLowerCase().includes(kw) ||
      p.authorName?.toLowerCase().includes(kw) ||
      (p.tags ?? []).some((t) => t.toLowerCase().includes(kw))
  );
}

/* ---------- 指南 02 全局搜索（/search） ---------- */

/** 同一概念的别名取并集，多个概念跨字段取交集。 */
export function buildSearchPostFilter(keyword: string): string {
  const groups = contentGroups(keyword);
  const tag = (term: string) => "tags~" + q(JSON.stringify(term));
  const filter = pbGroups(groups).map(group => {
    const likes = group.flatMap(term =>
      ["title", "excerpt", "authorName"].map(field => field + "~" + q(term)));
    // 特征词也允许出现在复合话题（如「白毛猫耳」）中。
    const tags = hasTraits([group]) ? group.map(word => "tags~" + q(word)) : group.map(tag);
    return "(" + [...likes, ...tags].join(" || ") + ")";
  }).join(" && ");
  return groups.length > 1 ? "((" + filter + ") || " + tag(keyword.trim()) + ")" : filter;
}

export function matchSearchPost(post: Post, keyword: string, groups = contentGroups(keyword)): boolean {
  const phrase = keyword.trim().toLowerCase();
  if (!phrase || post.isAd) return false;
  const fields = [post.title, post.excerpt, post.authorName].map(value => (value ?? "").toLowerCase());
  const tags = (post.tags ?? []).map(tag => tag.toLowerCase());
  return tags.includes(phrase) || groups.every(group => {
    const partial = hasTraits([group]);
    return group.some(word => {
      const term = word.toLowerCase();
      return fields.some(value => value.includes(term)) || tags.some(tag => partial ? tag.includes(term) : tag === term);
    });
  });
}

export interface SearchPostsPage {
  posts: Post[];
  totalItems: number;
  page: number;
  totalPages: number;
}

/**
 * 全局搜索的笔记结果只出已发布帖子，相关度优先，同级按发布时间和 ID。
 * 离线/本地演示回落 `getPosts()`（含本机副本与 mock）再客户端分页。
 */
export async function searchPostsPaged({
  keyword,
  page = 1,
  perPage = 10,
  strict = false,
}: {
  keyword: string;
  page?: number;
  perPage?: number;
  /** strict = 远程不可达时抛出而不是回落 mock/空结果（搜索页用；默认保持既有契约） */
  strict?: boolean;
}): Promise<SearchPostsPage> {
  const kw = keyword.trim();
  if (!kw) return { posts: [], totalItems: 0, page, totalPages: 0 };
  const remote = await remoteBoot();
  if (!remote || demoLocal()) {
    if (strict && !isIntentionalMock()) throw new Error("搜索服务暂不可达");
    const groups = contentGroups(kw);
    const hits = (await getPosts()).filter((post) => matchSearchPost(post, kw, groups));
    const all = rankMatches(hits, kw, p => ({
      primary: [p.title], secondary: [...(p.tags ?? []), p.authorName], description: p.excerpt,
    }));
    return {
      posts: all.slice((page - 1) * perPage, page * perPage),
      totalItems: all.length,
      page,
      totalPages: Math.max(1, Math.ceil(all.length / perPage)),
    };
  }
  const res = await searchPage(
    `${PUBLISHED} && isAd=false && ${buildSearchPostFilter(kw)}`, kw, page, perPage,
    (filter, current, size) => pb().collection("posts").getList<Row>(current, size, {
      filter,
      sort: "-time,id",
      ...(forumProjectionEnabled ? { fields: FEED_POST_FIELDS } : {}),
      requestKey: rk(),
    }),
    rows => rankMatches(rows, kw, row => ({
      primary: [String(row.title)], secondary: [...(Array.isArray(row.tags) ? row.tags : []), String(row.authorName ?? "")],
      description: String(row.excerpt ?? ""),
    })),
  );
  const posts = await overlayAuthors(parsePostRows(res.items), FORUM_USER_FIELDS);
  return { posts, totalItems: res.totalItems, page: res.page, totalPages: res.totalPages };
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

// 普通帖需已发布，广告保持原精选门槛。两种分页方式共用同一范围。
export function plazaEligible(post: Post) {
  return (!post.status || post.status === "published") && (!post.isAd || !!post.featured);
}
export async function getPlazaFeed(): Promise<{ posts: Post[]; ads: AdSlot[] }> {
  const mockFeed = () => ({
    posts: mockPosts.filter(plazaEligible),
    ads: mockAdSlots,
  });
  const remote = await remoteBoot();
  if (remote) {
    let published: Post[] = [];
    try {
      const rows = await listRows("posts", `${PUBLISHED} && ${plazaScope}`, "-time");
      published = await overlayAuthors(parsePostRows(rows)); // 批次10 作者覆盖
    } catch { published = []; }
    const ads = await getPlazaAds();
    // 批次8：远程模式 mock 垫底仅本地演示放行（生产广场只出真实已发布帖/广告行）
    const base = demoLocal() ? mockFeed() : { posts: [], ads: [] };
    return result(
      { posts: mergeById(published, base.posts), ads: mergeById(ads, base.ads) },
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
 * 按发布时间与 ID 稳定分页，推荐和探索仅调整当前批次。
 * - 回落路径（离线/demoLocal/开关关）：整段退回 getPlazaFeed().posts +
 *   filterByKeyword/matchCategory 客户端过滤，paged=false——读取教义不动（细节④⑤）；
 * - 真分页查询失败**抛错上抛**（loader ErrorBox 诚实展示；RSC 首屏调用方自行
 *   catch 降级——page.tsx plazaFirstScreen try/catch，forumFirstScreen 同款）；
 * - overlayAuthors 照常（每页 +1 次 users 批查，R5 已接受）；
 * - 广告不随分页（getPlazaAds 挂载期一次，PlazaFeedLoader 消费）。
 */
export async function getPlazaFeedPaged(
  opts: Partial<PlazaQuery> = {}
): Promise<PlazaPage> {
  const { keyword = "", category = "", page = 1, perPage = 20 } = opts;
  const remote = await remoteBoot();
  if (!featureFlags.serverPagedPlaza || !remote || demoLocal()) {
    const feed = await getPlazaFeed();
    const items = filterByKeyword(feed.posts, keyword).filter((p) => matchCategory(p, category));
    return { items, totalItems: items.length, page: 1, totalPages: 1, paged: false, remote };
  }
  const res = await readPostPage({ channel: "plaza", keyword, category, page, perPage });
  const items = await overlayAuthors(parsePostRows(res.items), FORUM_USER_FIELDS);
  return { items, totalItems: res.totalItems, page: res.page, totalPages: res.totalPages, paged: true, remote };
}

// 国际公开编号和作者私稿都不能交给旧帖的批量查询或浏览上报。
function communityId(id: string) {
  return internationalEdition && (id.startsWith("pub_") || id.startsWith("intl_"));
}

export async function getPostById(id: string): Promise<Post | undefined> {
  if (internationalEdition && id.startsWith("pub_")) return;
  if (internationalEdition && id.startsWith("intl_")) {
    if (isServer()) return;
    return (await import("../../edition/publications")).inspectPublication(id);
  }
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
  const sample = !remote || demoLocal() ? findPostById(id) : undefined;
  return result(sample ? { ...sample, authorHandle: sample.authorHandle ?? findUserById(sample.authorId)?.handle } : undefined, remote);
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

/** 私有管理行：`rowId` = 服务器真实行 id（legacyId 可能重复，管理操作必须绑它）。 */
export type ManagedPost = Post & { updatedAt: string; rowId?: string };

/** 私有管理列表使用当前会话和真实状态，公开作者页继续使用 getPostsByAuthor。 */
export async function loadMyPosts(authorId: string, { draftsOnly = false }: { draftsOnly?: boolean } = {}): Promise<ManagedPost[]> {
  if (internationalEdition) {
    const current = await (await import("../../edition/publications")).ownPublications(authorId);
    const archive = await originalManagedPosts(authorId, draftsOnly).catch(error => {
      if (!current.length) throw error;
      return [];
    });
    if (sessionUserId() !== authorId) throw Error("登录状态已变化，请重新登录。");
    return [...current, ...archive.filter(item => !item.id.startsWith("intl_"))]
      .sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }
  return originalManagedPosts(authorId, draftsOnly);
}

async function originalManagedPosts(authorId: string, draftsOnly: boolean): Promise<ManagedPost[]> {
  if (apiConfig.backend === "mock") {
    return draftsOnly ? [] : (await getPostsByAuthor(authorId)).map((post) => ({ ...post, updatedAt: post.time }));
  }
  if (!(await remoteBoot())) throw new Error("暂时无法连接帖子服务，请重试。");
  if (sessionUserId() !== authorId) throw new Error("登录状态已变化，请重新登录。");
  const rows = await pb().collection("posts").getFullList<Row>({
    filter: "authorId=" + q(authorId) + (draftsOnly ? ' && (status="draft" || status="pending")' : ""),
    sort: "-updated,-id",
    requestKey: rk(),
  });
  if (sessionUserId() !== authorId) throw new Error("登录状态已变化，请重新登录。");
  return rows.flatMap((row) => {
    const post = parseRow(postSchema, withId(row));
    if (!post || post.authorId !== authorId) return [];
    if (draftsOnly && post.status !== "draft" && post.status !== "pending") return [];
    const updatedAt = typeof row.updated === "string" && row.updated ? row.updated : post.time;
    return [{ ...withPostPhoto(row, post), updatedAt, rowId: String(row.id) }];
  });
}

/* ---------- 帖子查询（我的收藏 / 我的喜欢 / 个人主页） ---------- */

/** 按 ID 批量取帖子（保持传入顺序；远程用户帖优先，其余回落 mock；查不到静默跳过） */
export async function getPostsByIds(ids: string[], { reportFailure = false }: { reportFailure?: boolean } = {}): Promise<Post[]> {
  const safeIds = (ids ?? []).filter(id => !communityId(id));
  if (!safeIds.length) return [];
  const remote = await remoteBoot();
  if (!remote && reportFailure && apiConfig.backend !== "mock") {
    throw new Error("暂时无法连接笔记服务");
  }
  const found = new Map<string, Post>();
  if (remote && safeIds.length) {
    try {
      const filter = `${PUBLISHED} && (${safeIds.map((id) => `legacyId=${q(id)}`).join(" || ")})`;
      const rows = await listRows("posts", filter);
      for (const p of await overlayAuthors(parsePostRows(rows))) found.set(p.id, p); // 批次10 作者覆盖
    } catch (error) {
      if (reportFailure) throw error;
    }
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
  if (!legacyId || isServer() || communityId(legacyId)) return;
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

/** 按商品版本、完整话题分页。先筛选再分页，避免老教程被新作品淹没。 */
export async function kitPosts(kitId: string | string[], tutorial: boolean | null, page: number, perPage: number) {
  const versions = (Array.isArray(kitId) ? kitId : [kitId]).filter(Boolean);
  if (!versions.length) return { items: [], totalPages: 0, totalItems: 0 };
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("社区暂不可用");
    const matches = mergeById(getVisibleLocalPosts(), mockPosts).filter(p =>
      p.kitId && versions.includes(p.kitId) && !p.isAd && (!p.status || p.status === "published") &&
      (tutorial === null || Boolean(p.tags?.includes("教程")) === tutorial)
    );
    return { items: matches.slice((page - 1) * perPage, page * perPage), totalItems: matches.length, totalPages: Math.ceil(matches.length / perPage) };
  }
  const tag = tutorial === null ? "" : "tags" + (tutorial ? "~" : "!~") + q('"教程"');
  const rows = await pb().collection("posts").getList<Row>(page, perPage, {
    filter: [PUBLISHED, "(" + versions.map(id => "kitId=" + q(id)).join(" || ") + ")", "isAd=false", tag].filter(Boolean).join(" && "),
    sort: "-created,id", requestKey: rk(),
  });
  return { items: parsePostRows(rows.items), totalPages: rows.totalPages, totalItems: rows.totalItems };
}

/** 详情页只查最近几篇公开笔记，避免整批读取作者历史。 */
export async function otherAuthorNotes(authorId: string, currentId: string) {
  if (!authorId || communityId(currentId)) return [];
  try {
    const remote = await remoteBoot();
    const rows = remote ? await pb().collection("posts").getList<Row>(1, 4, {
      filter: PUBLISHED + " && authorId=" + q(authorId) + " && isAd=false",
      sort: "-created,id", requestKey: rk(), skipTotal: true,
    }) : null;
    const posts = rows ? parsePostRows(rows.items) : isIntentionalMock() ? mockPosts : [];
    return posts.filter(p => p.authorId === authorId && !p.isAd && p.id !== currentId &&
      (!p.status || p.status === "published")).slice(0, 3);
  } catch {
    return [];
  }
}
