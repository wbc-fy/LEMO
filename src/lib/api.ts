/**
 * ============================================================
 * 乐模 LEMO —— 数据访问层（API 层）
 * ============================================================
 * 设计目标（对应用户要求"后期连接后端方便"）：
 *   1. 页面/组件只调用本文件的函数，不直接接触 mock 数据；
 *   2. 首版内部返回本地 mock（带模拟延迟），后端就绪后，
 *      只需把函数体替换为 fetch(`${apiConfig.baseUrl}/xxx`)，
 *      入参出参类型不变，调用方零改动；
 *   3. 所有函数永不 reject 出未处理异常：出错时抛出的 Error
 *      由页面 error.tsx / 组件空状态兜底展示（规范 §04.2）。
 *
 * 用户本地新增的数据（藏品/收藏集/会话）首版写入 localStorage
 * 模拟持久化，读写均有 try/catch 兜底（见 utils.storageGet/Set）。
 */
import { apiConfig, buildConfig, storageKeys } from "./config";
import {
  CURRENT_USER_ID,
  findBuildModel,
  findOrgBySlug,
  findPostById,
  findSetById,
  findUserByHandle,
  findUserById,
  mockAchievements,
  mockAdSlots,
  mockBuildModels,
  mockCollectionSets,
  mockNotifications,
  mockOrgs,
  mockOwnedModels,
  mockPosts,
  mockPublicModels,
  mockUsers,
  mockVirtualCollectibles,
} from "./mock";
import type {
  AdSlot,
  Achievement,
  AppNotification,
  BuildModelDetail,
  BuildModelSummary,
  BuildSessionState,
  CollectionSet,
  Organization,
  OwnedModel,
  Post,
  User,
  VirtualCollectible,
} from "./types";
import { storageGet, storageSet } from "./utils";

/* ---------- 内部工具 ---------- */

/** 模拟网络延迟（接真实后端后可删除） */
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

/**
 * 后端接入模板（示例，替换 getPosts 时取消注释）：
 *
 * export async function getPosts(board?: string): Promise<Post[]> {
 *   const query = board ? `?board=${encodeURIComponent(board)}` : "";
 *   const res = await fetch(`${apiConfig.baseUrl}/posts${query}`, { cache: "no-store" });
 *   if (!res.ok) throw new Error(`获取帖子失败：HTTP ${res.status}`);
 *   return res.json();
 * }
 */

/* ---------- 用户 ---------- */

/** 当前登录用户（首版固定 mock；后端接入后换成会话接口） */
export async function getCurrentUser(): Promise<User> {
  const user = findUserById(CURRENT_USER_ID);
  if (!user) throw new Error("当前用户不存在（mock 数据异常）");
  return mockReturn(user);
}

export async function getUserByHandle(handle: string): Promise<User | undefined> {
  return mockReturn(findUserByHandle(handle));
}

/** 首页侧边栏"活跃玩家"：按关注者数取前 N 位（正式版由后端按活跃度计算） */
export async function getFeaturedUsers(limit = 5): Promise<User[]> {
  const sorted = [...mockUsers].sort(
    (a, b) => (b.stats?.followers ?? 0) - (a.stats?.followers ?? 0)
  );
  return mockReturn(sorted.slice(0, Math.max(1, limit)));
}

/* ---------- 论坛 / 广场 ---------- */

/** 获取帖子列表；可按板块过滤（"全部"或空表示不过滤） */
export async function getPosts(board?: string): Promise<Post[]> {
  const list =
    board && board !== "全部" ? mockPosts.filter((p) => p.board === board) : mockPosts;
  // 论坛流不输出广告帖（规范 §08.2：论坛不插商业广告；广告只属于广场）
  return mockReturn(list.filter((p) => !p.isAd));
}

/** 广场推荐流：精选帖 + 广告位（广告必须带标识，由渲染层保证） */
export async function getPlazaFeed(): Promise<{ posts: Post[]; ads: AdSlot[] }> {
  const featured = mockPosts.filter((p) => p.featured);
  return mockReturn({ posts: featured, ads: mockAdSlots });
}

export async function getPostById(id: string): Promise<Post | undefined> {
  return mockReturn(findPostById(id));
}

/** 广场"精选收藏集"横向栏：仅公开收藏集 */
export async function getFeaturedSets(): Promise<CollectionSet[]> {
  return mockReturn(mockCollectionSets.filter((s) => s.isPublic));
}

/** 按作者查帖子（官方主页展示其发布内容；广告帖保留标识） */
export async function getPostsByAuthor(authorId: string): Promise<Post[]> {
  return mockReturn(mockPosts.filter((p) => p.authorId === authorId));
}

/* ---------- 官方分区 ---------- */

export async function getOrgs(): Promise<Organization[]> {
  return mockReturn(mockOrgs);
}

export async function getOrgBySlug(slug: string): Promise<Organization | undefined> {
  return mockReturn(findOrgBySlug(slug));
}

/* ---------- 数字展柜 ---------- */

/**
 * 获取某用户的实体藏品。
 * 当前用户的本地新增记录（localStorage）会合并进结果并置顶。
 */
export async function getOwnedModels(ownerId: string): Promise<OwnedModel[]> {
  const base =
    ownerId === CURRENT_USER_ID
      ? [...mockOwnedModels, ...mockPublicModels.filter((m) => m.ownerId === ownerId)]
      : mockPublicModels.filter((m) => m.ownerId === ownerId);
  // 合并本地新增（首版模拟持久化；后端接入后改为接口返回）
  const localAdded = storageGet<OwnedModel[]>(storageKeys.addedModels, []).filter(
    (m) => m.ownerId === ownerId
  );
  return mockReturn([...localAdded, ...base]);
}

/** 获取虚拟收藏（含预拼装完成后本地写入的记录） */
export async function getVirtualCollectibles(ownerId: string): Promise<VirtualCollectible[]> {
  const base = mockVirtualCollectibles.filter((v) => v.ownerId === ownerId);
  const local = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []).filter(
    (v) => v.ownerId === ownerId
  );
  return mockReturn([...local, ...base]);
}

/** 新增实体藏品（首版写 localStorage；后端接入后 POST /api/cabinet/models） */
export async function addOwnedModel(item: OwnedModel): Promise<{ ok: boolean }> {
  const existing = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const ok = storageSet(storageKeys.addedModels, [item, ...existing]);
  await delay(150); // 模拟提交延迟，让加载态可见
  if (!ok) throw new Error("本地存储写入失败：藏品未保存，请检查浏览器存储设置后重试");
  return { ok: true };
}

/** 获取收藏集（mock + 用户本地创建的） */
export async function getCollectionSets(ownerHandle: string): Promise<CollectionSet[]> {
  const base = mockCollectionSets.filter((s) => s.ownerHandle === ownerHandle);
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).filter(
    (s) => s.ownerHandle === ownerHandle
  );
  return mockReturn([...local, ...base]);
}

export async function getCollectionSet(
  ownerHandle: string,
  setId: string
): Promise<CollectionSet | undefined> {
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).find(
    (s) => s.id === setId && s.ownerHandle === ownerHandle
  );
  if (local) return mockReturn(local);
  const found = findSetById(setId);
  return mockReturn(found && found.ownerHandle === ownerHandle ? found : undefined);
}

/** 保存/更新收藏集（本地持久化；后端接入后 PUT /api/cabinet/sets） */
export async function saveCollectionSet(set: CollectionSet): Promise<{ ok: boolean }> {
  const all = storageGet<CollectionSet[]>(storageKeys.userSets, []);
  const next = [set, ...all.filter((s) => s.id !== set.id)];
  const ok = storageSet(storageKeys.userSets, next);
  if (!ok) throw new Error("本地存储写入失败：收藏集未保存");
  return { ok: true };
}

/* ---------- 3D 预拼装 ---------- */

/** 型号列表（摘要字段，列表页不加载完整 3D 资源 —— 规范 §05.2） */
export async function getBuildModels(): Promise<BuildModelSummary[]> {
  const summaries: BuildModelSummary[] = mockBuildModels.map((m) => ({
    id: m.id,
    name: m.name,
    series: m.series,
    category: m.category,
    difficulty: m.difficulty,
    cover: m.cover,
    integrity: m.integrity,
    estQuickMinutes: m.estQuickMinutes,
    partsCount: m.partsCount,
    stepsCount: m.stepsCount,
  }));
  return mockReturn(summaries);
}

/** 型号完整资料包（仅工作台页面按需加载） */
export async function getBuildModelDetail(id: string): Promise<BuildModelDetail | undefined> {
  return mockReturn(findBuildModel(id));
}

/** 成就定义列表 */
export async function getAchievements(): Promise<Achievement[]> {
  return mockReturn(mockAchievements);
}

/**
 * 保存拼装会话（退出前自动保存 + 断点恢复，规范 §06.2/§09.2）。
 * 同时维护一个索引列表，供型号列表页展示"继续上次进度"。
 */
export function saveBuildSession(state: BuildSessionState): void {
  storageSet(buildConfig.sessionStoragePrefix + state.modelId, state);
  const index = storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
  const next = [state, ...index.filter((s) => s.modelId !== state.modelId)].slice(0, 20);
  storageSet(buildConfig.indexStorageKey, next);
}

/** 读取某型号的会话存档；无存档返回 null */
export function loadBuildSession(modelId: string): BuildSessionState | null {
  return storageGet<BuildSessionState | null>(
    buildConfig.sessionStoragePrefix + modelId,
    null
  );
}

/** 全部会话存档（列表页"继续上次进度"） */
export function loadAllSessions(): BuildSessionState[] {
  return storageGet<BuildSessionState[]>(buildConfig.indexStorageKey, []);
}

/** 预拼装完成 → 生成虚拟收藏记录（不伪装成实体库存，规划 §08） */
export function grantVirtualCollectible(item: VirtualCollectible): boolean {
  const all = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []);
  // 幂等：同型号+模式已存在则不重复写入
  if (all.some((v) => v.modelId === item.modelId && v.mode === item.mode)) return true;
  return storageSet(storageKeys.virtualCollectibles, [item, ...all]);
}

/* ---------- 互动（点赞） ---------- */

/** 读取本地点赞记录（首版仅本地；后端接入后改为账号维度接口） */
export function getLikedPostIds(): string[] {
  return storageGet<string[]>(storageKeys.likedPosts, []);
}

/** 切换点赞状态，返回切换后是否已赞 */
export function toggleLikePost(postId: string): boolean {
  const liked = getLikedPostIds();
  const isLiked = liked.includes(postId);
  const next = isLiked ? liked.filter((id) => id !== postId) : [...liked, postId];
  storageSet(storageKeys.likedPosts, next);
  return !isLiked;
}

/* ---------- 互动（收藏 —— 小红书式星标收藏） ---------- */

/** 读取本地收藏记录（首版仅本地；后端接入后改为账号维度接口） */
export function getFavoritedPostIds(): string[] {
  return storageGet<string[]>(storageKeys.favoritedPosts, []);
}

/** 切换收藏状态，返回切换后是否已收藏 */
export function toggleFavoritePost(postId: string): boolean {
  const favs = getFavoritedPostIds();
  const isFav = favs.includes(postId);
  const next = isFav ? favs.filter((id) => id !== postId) : [...favs, postId];
  storageSet(storageKeys.favoritedPosts, next);
  return !isFav;
}

/* ---------- 帖子查询（我的收藏 / 我的喜欢 / 个人主页） ---------- */

/** 按 ID 批量取帖子（保持传入顺序；查不到的 ID 静默跳过） */
export async function getPostsByIds(ids: string[]): Promise<Post[]> {
  const byId = new Map(mockPosts.map((p) => [p.id, p]));
  const result = (ids ?? [])
    .map((id) => byId.get(id))
    .filter((p): p is Post => Boolean(p));
  return mockReturn(result);
}

/**
 * 某用户主页公开的"喜欢"列表。
 * mock 实现：按用户 ID 确定性挑选一批他人帖子模拟其公开喜欢记录，
 * 后端接入后替换为 GET /api/users/:id/likes。
 */
export async function getPublicLikes(userId: string): Promise<Post[]> {
  const seed = (userId ?? "").length;
  const liked = mockPosts
    .filter((p, i) => !p.isAd && p.authorId !== userId && (i + seed) % 3 !== 0)
    .slice(0, 8);
  return mockReturn(liked);
}

/* ---------- 消息通知 ---------- */

/** 消息列表（小红书式互动消息；后端接入后 GET /api/notifications） */
export async function getNotifications(): Promise<AppNotification[]> {
  return mockReturn(mockNotifications);
}

/* ---------- 本地发布（演示闭环：发布 → 存本地 → 首页客户端合并展示） ---------- */

/** 读取本机发布的帖子（仅客户端有值；SSR 返回空数组） */
export function getLocalPosts(): Post[] {
  return storageGet<Post[]>(storageKeys.localPosts, []);
}

/** 保存一条本地发布的帖子（置顶插入）；写入失败返回 false */
export function addLocalPost(post: Post): boolean {
  if (!post?.id) return false;
  const all = getLocalPosts();
  return storageSet(storageKeys.localPosts, [post, ...all]);
}
