/**
 * 数字展柜域（数据访问层拆分模块 6/8）—— 实体藏品 / 虚拟收藏 / 收藏集。
 * 模式详见 ./index.ts 总纲；本域特有：读 = 远程行（权威）+ localStorage 副本
 * （离线兜底）按 id 去重合并、用户新增置顶；mock 内容垫底仅离线/本地演示放行
 * （批次8 demoLocal 门控——展柜内容无 DB 种子，本地演示靠它撑窗口；生产远程
 * 含生产 demo 壳账号登录一律不垫）。写 = 本地立即写 +
 * 远程写穿，两路都失败才抛错（录入表单错误态展示，规范 §04.2）。
 * getFeaturedSets 虽被广场页消费，但查 collection_sets 表返回 CollectionSet，
 * 归本域（调用方经 barrel 零感知）。
 */
import { requirePhone } from "@/lib/phoneGate";
import { apiConfig, storageKeys } from "../config";
import { CURRENT_USER_ID } from "../mock/users";
import {
  findSetById,
  mockCollectionSets,
  mockOwnedModels,
  mockPublicModels,
  mockVirtualCollectibles,
} from "../mock/cabinet";
import { isDemoSession, pb, pbPublic, sessionUserId } from "../pocketbase";
import {
  collectionSetSchema,
  normalizeCabinetStatus,
  ownedModelSchema,
  parseRow,
  parseRows,
  virtualCollectibleSchema,
} from "../schemas";
import type {
  CabinetSortDir,
  CollectionSet,
  CoverStyle,
  ModelPhoto,
  OwnedModel,
  VirtualCollectible,
} from "../types";
import { storageGet, storageSet } from "../utils";
import {
  applyPhotoEdit,
  currentOwnerId,
  delay,
  demoLocal,
  derivePhotoList,
  listRows,
  mergeById,
  mockReturn,
  q,
  remoteBoot,
  result,
  rk,
  rowByLegacyId,
  serializeOwnedModel,
  serializeSet,
  serializeVirtual,
  uploadPhotoMulti,
  withId,
} from "./core";
import type { PhotoEdit, Row } from "./core";

/** B5 版本冲突判定：钩子 400 + 中文文案（statusCode 分档教义同 pbErrorText） */
function isVersionConflict(err: unknown): boolean {
  const st = (err as { status?: number })?.status;
  const msg =
    (err as { response?: { message?: string } })?.response?.message ??
    (err as { message?: string })?.message ??
    "";
  return st === 400 && msg.includes("别的设备");
}

/** 广场"精选收藏集"横向栏：仅公开收藏集（远程公开集；mock 内容集仅离线/本地演示垫底，批次8） */
export async function getFeaturedSets(): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let pub: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await listRows("collection_sets", "isPublic=true", "-created");
      pub = parseRows(collectionSetSchema, rows.map(withId));
    } catch { pub = []; }
  }
  const pad = !remote || demoLocal();
  return result(mergeById(pub, pad ? mockCollectionSets.filter((s) => s.isPublic) : []), remote);
}

/* ---------- 数字展柜 ---------- */

/**
 * 批次13④：photo 多文件行 → photos 三档派生 + cover.url 回填**选中封面**：
 * cover.photo（持久化 filename）命中 photos → 该图 640x0；未命中/缺省 → photos[0]
 * （防御：删图后旧选中键失效自动降级）；无图 → 不设 url 落回预设渐变。
 * 卡片消费点（OwnedModelCard/VirtualCard/CollectionBlocks）吃 cover.url **零改动**；
 * mock 49 处 cover 无 photo 键天然兼容。photos 派生不入库（avatar.url 同款教义）。
 */
function withPhotos<T extends { cover: CoverStyle; photos?: ModelPhoto[] }>(
  row: Row,
  parsed: T
): T {
  const photos = derivePhotoList(row);
  if (!photos.length) return { ...parsed, photos };
  const chosenName = typeof parsed.cover?.photo === "string" ? parsed.cover.photo : "";
  const chosen = photos.find((p) => p.filename === chosenName) ?? photos[0];
  return { ...parsed, photos, cover: { ...parsed.cover, url: chosen.url } };
}

/** cover 剥 url 入库（serializeOwnedModel 同款约定：图片真相源=photo 文件字段，
 *  photo 选中键**保留**——它是用户选择不是派生地址，批次13④） */
function coverJson(cover: CoverStyle): Record<string, unknown> {
  const { url: _u, ...rest } = cover;
  return rest;
}

/** 市场只需要展柜标识，不拉取照片、价格和备注。 */
export async function cabinetKitReferences(ownerId: string): Promise<{ id: string; kitId?: string }[]> {
  if (!(await remoteBoot()) || demoLocal()) return getOwnedModels(ownerId);
  const rows = await pb().collection("owned_models").getFullList<Row>({
    filter: `ownerId=${q(ownerId)}`, fields: "id,legacyId,kitId", requestKey: rk(),
  });
  const local = storageGet<OwnedModel[]>(storageKeys.addedModels, []).filter(m => m.ownerId === ownerId);
  const references = new Map(local.map(m => [m.id, m.kitId]));
  for (const row of rows) references.set(String(withId(row).id), String(row.kitId || ""));
  return Array.from(references, ([id, kitId]) => ({ id, kitId }));
}

// 普通编辑、换图和封面回写均可能重新送审。用同一份回执刷新权限和全部图片地址。
function savedModel(item: OwnedModel, row: Row): OwnedModel {
  const photos = derivePhotoList(row);
  const { url, ...cover } = item.cover;
  const chosen = cover.photo ? photos.find(p => p.filename === cover.photo) : url ? photos[0] : undefined;
  // 没有自传照片时，保留模型库带入的封面。
  const fallback = !cover.photo && !item.photos?.length ? item.cover : cover;
  return {
    ...item,
    isPublic: row.isPublic === true,
    reviewKey: String(row.reviewKey || ""),
    baseUpdated: String(row.updated || ""),
    photos,
    cover: chosen ? { ...cover, url: chosen.url } : fallback,
  };
}

/** 单独修改关联，避免用旧副本覆盖另一台设备的照片和备注。 */
export async function bindCabinetKit(item: OwnedModel, kitId: string, tags?: Pick<OwnedModel, "brand" | "productLine">): Promise<OwnedModel> {
  if (currentOwnerId() !== item.ownerId) throw new Error("请重新登录后再试");
  if (await remoteBoot()) {
    const row = await rowByLegacyId("owned_models", item.id);
    if (row && row.ownerId === item.ownerId) {
      const updated = await pb().collection("owned_models").update<Row>(row.id, { ...tags, kitId }, {
        query: { expectedUpdatedAt: item.baseUpdated || String(row.updated ?? "") }, requestKey: rk(),
      });
      if (String(updated.kitId || "") !== kitId) throw new Error("关联保存失败");
      return patchLocalModel(savedModel({ ...item, ...tags, kitId }, updated));
    }
    if (!demoLocal()) throw new Error("请先同步藏品");
  } else if (item.baseUpdated) throw new Error("请联网后关联");
  const existing = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const next = { ...item, ...tags, kitId };
  if (!storageSet(storageKeys.addedModels, [next, ...existing.filter(m => m.id !== item.id || m.ownerId !== item.ownerId)])) {
    throw new Error("本机保存失败");
  }
  return next;
}

/**
 * 获取某用户的实体藏品：远程入库记录（权威）+ 本地副本（离线兜底）
 * + mock 内容，按 id 去重合并、用户新增置顶。
 */
export async function getOwnedModels(ownerId: string, requireServer = false): Promise<OwnedModel[]> {
  const remote = await remoteBoot();
  if (requireServer && !remote) throw Error("无法连接展柜");
  let added: OwnedModel[] = [];
  const legacyRows = new Set<string>();
  if (remote) {
    try {
      const rows = await pb().collection("owned_models").getFullList<Row>({ filter: `ownerId=${q(ownerId)}`, sort: "-created,id", requestKey: rk() });
      added = rows
        .map((r): OwnedModel | null => {
          const parsed = parseRow(ownedModelSchema, withId(r));
          if (!parsed) return null;
          if (!("productLine" in r)) legacyRows.add(parsed.id);
          // 批次13④：多图派生 + 选中封面回填（原批次3④ 单图内联派生升级，
          // getURL 需原始行 collectionId/id 故仍在 zod 解析前取行）
          return { ...withPhotos(r, parsed), baseUpdated: String(r.updated ?? "") };
        })
        .filter((m): m is OwnedModel => m !== null);
    } catch (error) { if (requireServer) throw error; added = []; }
  }
  /* localStorage 直读不经 zod 边界：旧状态值（building/sealed）在此归一为新四值 */
  const localAdded = storageGet<OwnedModel[]>(storageKeys.addedModels, [])
    .filter((m) => m.ownerId === ownerId && (apiConfig.backend === "mock" || ownerId === sessionUserId()))
    .map((m) => ({ ...m, status: normalizeCabinetStatus(m.status) }));
  // mock 种子内容（om1-om11 示例藏品）只对演示身份显示：mock 模式（ownerId=u1）
  // 或远程演示会话（isDemoSession）；真实注册用户只看自己的服务器数据，不混入 demo 示例。
  // 批次8：外层再加离线/本地演示门控——生产远程（isLocalBackend()=false，含生产
  // demo 壳账号登录）一律不垫 mock；本地演示展柜体验不变（本域无 DB 种子）
  let base: OwnedModel[] = [];
  if (!remote || demoLocal()) {
    base =
      ownerId === CURRENT_USER_ID || isDemoSession()
        ? [...mockOwnedModels, ...mockPublicModels.filter((m) => m.ownerId === ownerId)]
        : mockPublicModels.filter((m) => m.ownerId === ownerId);
  }
  // 旧版删除失败也会写入全局墓碑。仅过滤内置示例，不能让墓碑遮住仍存在的本人记录。
  const deleted = new Set(storageGet<string[]>(storageKeys.deletedModels, []));
  // 旧服务端没有目录字段时，保留本机录入的标签。已迁移的空值表示用户主动清除。
  const merged = mergeById(added, [...localAdded, ...base.filter(m => !deleted.has(m.id))]);
  if (legacyRows.size) {
    const local = new Map(localAdded.map(item => [item.id, item]));
    for (const item of merged) {
      const copy = local.get(item.id);
      if (copy && legacyRows.has(item.id) && item.brand === copy.brand && item.kitId === (copy.kitId || undefined)) {
        item.productLine = copy.productLine;
        item.marketPartIds = copy.marketPartIds;
      }
    }
  }
  return result(merged, remote);
}

/** R-10：公开展柜分页（服务端 getList；离线/本地演示保留原全量合并语义）。 */
export type CabinetPage<T> = {
  items: T[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  paged: boolean;
};

function cabinetPage<T>(items: T[], page: number, perPage: number, totalItems: number): CabinetPage<T> {
  return {
    items,
    page,
    perPage,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
    paged: true,
  };
}

/**
 * R-10 后续：公开展柜分页的查询条件——搜索 / 状态筛选 / 排序**一律下推服务端**。
 *
 * 为什么必须下推：分页后客户端只握有当前页，`filteredModels` 在页内过滤会出现
 * 「搜第 3 页的藏品搜不到、排序只在页内排」的假结果。改成服务端 filter + sort
 * 后，「加载更多」续的是同一组条件下的下一页，语义与未分页时一致。
 *
 * 离线/本地演示路径**不消费**这些条件：仍返回全量本地列表（paged=false），
 * 由 hook 用原客户端管线过滤，mock 体验不变。
 */
export type CabinetPageQuery = {
  /** 状态筛选（config.cabinetStatusFilters 同源四值；"all"/未知值 = 不筛选） */
  status?: string;
  statuses?: string[];
  brands?: string[];
  tags?: string[];
  /** 关键词（实体：modelName / brand / craftNote；虚拟：modelName；收藏集：title / subtitle） */
  q?: string;
  /** 排序字段（白名单见 CABINET_SORTS；未知 key 回落默认 -created,id） */
  sortKey?: string;
  /** 排序方向（缺省 desc；带符号 key 如 "-price" 优先于本字段） */
  sortDir?: CabinetSortDir;
};

/** 状态筛选白名单：只有这四个值能进 filter（脏值/注入串一律忽略，等同不筛选） */
const CABINET_STATUS_VALUES = new Set<string>(["display", "reserved", "stash", "done"]);

/** 排序白名单的一档：key → 升/降两种 PB sort（`id` 作次键保证分页全序，
 *  否则同时间/同价位行在页间可能重复或漏项）。 */
type SortPair = { asc: string; desc: string };

/** 实体藏品排序白名单（前端 sortKey → PB sort）：
 *   addedAt → created / -created（录入时间；PB created 是入库时服务端 autodate）
 *   price   → price / -price（未填价格的行由 PB 空值排序规则处理，与旧客户端"恒排末尾"近似）
 *   name    → modelName / -modelName
 *  其它一律回落 DEFAULT_CABINET_SORT。 */
const CABINET_SORTS: Record<string, SortPair> = {
  addedAt: { asc: "created,id", desc: "-created,id" },
  price: { asc: "price,id", desc: "-price,id" },
  name: { asc: "modelName,id", desc: "-modelName,id" },
};
const DEFAULT_CABINET_SORT = "-created,id";

/** 虚拟收藏排序白名单：完成时间 / 名称（UI 暂未开放，先留白名单防脏参数） */
const VIRTUAL_SORTS: Record<string, SortPair> = {
  completedAt: { asc: "completedAt,id", desc: "-completedAt,id" },
  name: { asc: "modelName,id", desc: "-modelName,id" },
};
const DEFAULT_VIRTUAL_SORT = "-created,id";

/** 收藏集排序：恒 -created,id（任务口径：收藏集不开放方向排序） */
const COLLECTION_SET_SORT = "-created,id";

/**
 * 白名单查表（未知 key → 默认排序）。
 * 方向优先级：显式 sortDir > key 前缀符号（"-price" = 降序）> 默认降序。
 */
function cabinetSort(
  table: Record<string, SortPair>,
  fallback: string,
  sortKey?: string,
  sortDir?: CabinetSortDir
): string {
  const raw = (sortKey ?? "").trim();
  if (!raw) return fallback;
  const signed = raw.startsWith("-");
  const hit = table[signed ? raw.slice(1) : raw];
  if (!hit) return fallback;
  const desc = sortDir ? sortDir !== "asc" : signed;
  return desc ? hit.desc : hit.asc;
}

/** 实体藏品 filter：ownerId 恒有；状态与关键词按白名单拼成合取式。
 *  ⚠️ 关键词只搜**公开可读**三列：note / buildLog 是隐藏字段（cabinetprivacy 钩子
 *  仅向本人序列化），拼进公开路径 filter 等于把私密备注变成"关键词探测"信道。 */
function ownedModelFilter(ownerId: string, query: CabinetPageQuery, legacy = false): string {
  const parts = [`ownerId=${q(ownerId)}`];
  const status = (query.status ?? "").trim();
  if (status && status !== "all" && CABINET_STATUS_VALUES.has(status)) {
    parts.push(`status=${q(status)}`);
  }
  const groups = [
    query.statuses?.filter(value => CABINET_STATUS_VALUES.has(value)).map(value => `status=${q(value)}`),
    query.brands?.map(value => `brand=${q(value)}`),
    query.tags?.map(value => `modelName~${q(value)} || craftNote~${q(value)}` + (legacy ? "" : ` || productLine~${q(value)}`)),
  ];
  for (const group of groups) if (group?.length) parts.push("(" + group.join(" || ") + ")");
  const kw = (query.q ?? "").trim();
  if (kw) {
    const like = q(kw); // q() 转义反斜杠与双引号：用户输入拼不出越权 filter 分支
    parts.push(`(modelName~${like} || brand~${like} || craftNote~${like}${legacy ? "" : ` || productLine~${like}`})`);
  }
  return parts.join(" && ");
}

/** 仅当公开展柜跨页且打开筛选时读取候选项，不拉取图片和私密字段。 */
export async function getCabinetFacets(ownerId: string) {
  await remoteBoot();
  return pb().collection("owned_models").getFullList<Pick<OwnedModel, "modelName" | "brand" | "productLine" | "craftNote" | "status">>({
    filter: `ownerId=${q(ownerId)}`,
    fields: "id,modelName,brand,productLine,craftNote,status",
    requestKey: rk(),
  });
}

/** 虚拟收藏 filter：ownerId + 名称关键词（虚拟藏品无状态筛选） */
function virtualFilter(ownerId: string, query: CabinetPageQuery): string {
  const parts = [`ownerId=${q(ownerId)}`];
  const kw = (query.q ?? "").trim();
  if (kw) parts.push(`modelName~${q(kw)}`);
  return parts.join(" && ");
}

/** 收藏集 filter：ownerHandle + 公开集 + 标题/副标题关键词 */
function collectionSetFilter(ownerHandle: string, query: CabinetPageQuery): string {
  const parts = [`ownerHandle=${q(ownerHandle)}`, "isPublic=true"];
  const kw = (query.q ?? "").trim();
  if (kw) {
    const like = q(kw);
    parts.push(`(title~${like} || subtitle~${like})`);
  }
  return parts.join(" && ");
}

/**
 * R-10 后续：实体藏品分页（服务端 filter + sort）。
 * `query` 缺省 = 原行为（ownerId + 录入时间降序），老调用点零改动。
 */
export async function getOwnedModelsPage(
  ownerId: string,
  page = 1,
  perPage = 24,
  query: CabinetPageQuery = {}
): Promise<CabinetPage<OwnedModel>> {
  const remote = await remoteBoot();
  if (!remote && typeof window!=="undefined" && !demoLocal()) return cabinetPage([],page,perPage,0);
  if (!remote || demoLocal()) {
    const all = await getOwnedModels(ownerId);
    return { items: all, page: 1, perPage: all.length || perPage, totalItems: all.length, totalPages: 1, paged: false };
  }
  try {
    const list = (legacy: boolean) => (typeof window==="undefined" || sessionUserId()===ownerId?pb():pbPublic()).collection("owned_models").getList<Row>(page, perPage, {
      filter: ownedModelFilter(ownerId, query, legacy),
      sort: cabinetSort(CABINET_SORTS, DEFAULT_CABINET_SORT, query.sortKey, query.sortDir),
      requestKey: rk(),
    });
    const res = await list(false).catch(error => {
      if (error?.status !== 400 || !(query.tags?.length || query.q?.trim())) throw error;
      return list(true);
    });
    const items = res.items
      .map((r): OwnedModel | null => {
        const parsed = parseRow(ownedModelSchema, withId(r));
        if (!parsed) return null;
        return { ...withPhotos(r, parsed), baseUpdated: String(r.updated ?? "") };
      })
      .filter((m): m is OwnedModel => m !== null);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    return cabinetPage([], page, perPage, 0);
  }
}

/** R-10 后续：虚拟收藏分页（服务端关键词 + 白名单排序） */
export async function getVirtualCollectiblesPage(
  ownerId: string,
  page = 1,
  perPage = 12,
  query: CabinetPageQuery = {}
): Promise<CabinetPage<VirtualCollectible>> {
  const remote = await remoteBoot();
  if (!remote || demoLocal()) {
    const all = await getVirtualCollectibles(ownerId);
    return { items: all, page: 1, perPage: all.length || perPage, totalItems: all.length, totalPages: 1, paged: false };
  }
  try {
    const res = await pb().collection("virtual_collectibles").getList<Row>(page, perPage, {
      filter: virtualFilter(ownerId, query),
      sort: cabinetSort(VIRTUAL_SORTS, DEFAULT_VIRTUAL_SORT, query.sortKey, query.sortDir),
      requestKey: rk(),
    });
    const items = res.items
      .map((r): VirtualCollectible | null => {
        const parsed = parseRow(virtualCollectibleSchema, withId(r));
        if (!parsed) return null;
        return { ...withPhotos(r, parsed), baseUpdated: String(r.updated ?? "") };
      })
      .filter((v): v is VirtualCollectible => v !== null);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    return cabinetPage([], page, perPage, 0);
  }
}

/** R-10 后续：收藏集分页（服务端关键词；排序恒 -created,id） */
export async function getCollectionSetsPage(
  ownerHandle: string,
  page = 1,
  perPage = 12,
  query: CabinetPageQuery = {}
): Promise<CabinetPage<CollectionSet>> {
  const remote = await remoteBoot();
  if (!remote || demoLocal()) {
    const all = await getCollectionSets(ownerHandle);
    return { items: all.filter((s) => s.isPublic), page: 1, perPage: all.length || perPage, totalItems: all.filter((s) => s.isPublic).length, totalPages: 1, paged: false };
  }
  try {
    const res = await pb().collection("collection_sets").getList<Row>(page, perPage, {
      filter: collectionSetFilter(ownerHandle, query),
      sort: COLLECTION_SET_SORT,
      requestKey: rk(),
    });
    const items = res.items
      .map((r): CollectionSet | null => {
        const parsed = parseRow(collectionSetSchema, withId(r));
        return parsed ? { ...parsed, baseUpdated: String(r.updated ?? "") } : null;
      })
      .filter((s): s is CollectionSet => s !== null);
    return cabinetPage(items, res.page, res.perPage, res.totalItems);
  } catch {
    return cabinetPage([], page, perPage, 0);
  }
}

/** 只为分享页补齐跨页引用。服务器不带柜主会话，归属与业务 ID 同时匹配。 */
export async function getShowcaseReferences(owner: string, keys: string[]) {
  const refs: (OwnedModel | VirtualCollectible)[] = [];
  const ids = [...new Set(keys)];
  if (typeof window !== "undefined") return refs;
  for (let i = 0; i < ids.length; i += 24) {
    const filter = "ownerId=" + q(owner) + " && (" + ids.slice(i, i+24)
      .map(id => "(legacyId=" + q(id) + " || id=" + q(id) + ")").join(" || ") + ")";
    for (const table of ["owned_models","virtual_collectibles"]) {
      const rows = await pb().collection(table).getFullList<Row>({ filter, requestKey: rk(),cache:"no-store" });
      for (const row of rows) {
        if (table === "owned_models") {
          const item = parseRow(ownedModelSchema, withId(row));
          if (item) refs.push(withPhotos(row,item));
        } else {
          const item = parseRow(virtualCollectibleSchema, withId(row));
          if (item) refs.push(withPhotos(row,item));
        }
      }
    }
  }
  return refs;
}

/** R-10：收藏集详情只按引用 id 取藏品，不再拉用户全量展柜。 */
export async function getOwnedModelsByIds(ownerId: string, ids: string[]): Promise<OwnedModel[]> {
  if (!ids.length) return [];
  if (!(await remoteBoot())) return (await getOwnedModels(ownerId)).filter(m => m.isPublic && !m.reviewKey);
  const unique = [...new Set(ids.filter((id) => /^[a-zA-Z0-9]{15}$/.test(id)))];
  if (!unique.length) return [];
  const out: OwnedModel[] = [];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const filter = `ownerId=${q(ownerId)} && (${chunk.map((id) => `id=${q(id)}`).join(" || ")})`;
    try {
      const rows = await pbPublic().collection("owned_models").getFullList<Row>({ filter, requestKey: rk(), cache: "no-store" });
      for (const row of rows) {
        const parsed = parseRow(ownedModelSchema, withId(row));
        if (parsed) out.push({ ...withPhotos(row, parsed), baseUpdated: String(row.updated ?? "") });
      }
    } catch {
      /* 单块失败不阻塞其余；页面按缺失处理 */
    }
  }
  return out;
}

/**
 * 服务器单件实体藏品（分享页 /u/[handle]/collectibles/[id] 与分享前置探测的唯一读取口）。
 *
 * 与 getOwnedModels 的关键差别——**只讲服务器事实**：不并 localStorage 本机副本、
 * 不垫 om1-om11 演示种子、不走 result() 的 250ms 演示延迟。理由：分享页的读者是访客，
 * 本机独有的件与演示种子在访客端根本不存在；页面若给本地演示垫 mock，就会出现
 * 「探测说没同步、页面却渲染得出来」的自相矛盾。查无 → undefined → 页面 notFound，
 * 就是诚实语义（同 getCollectionSet 生产远程无此集返回 undefined 的先例）。
 *
 * 按柜主和公开状态筛选。与 withId 一致，仅 legacyId 为空的旧记录按真实 id 匹配，
 * 绑上 handle 解析出的 ownerId 才能杜绝「拿别人的 handle 拼别人的展品 id 也能开」。
 */
async function fetchServerOwnedModel(
  ownerId: string,
  legacyId: string
): Promise<OwnedModel | undefined> {
  if (!(await remoteBoot())) return undefined;
  try {
    const row = await (typeof window === "undefined" ? pb() : pbPublic())
      .collection("owned_models")
      .getFirstListItem<Row & { id: string }>(
        `ownerId=${q(ownerId)} && (legacyId=${q(legacyId)} || (legacyId="" && id=${q(legacyId)})) && isPublic=true && reviewKey=""`,
        { requestKey: rk(), cache: "no-store" }
      )
      .catch(() => null);
    if (!row) return undefined;
    const parsed = parseRow(ownedModelSchema, withId(row));
    return parsed ? withPhotos(row, parsed) : undefined;
  } catch {
    return undefined; // 查无行（getFirstListItem 无匹配即抛）与网络失败同口径：当作"没有"
  }
}

/** 分享页读取端（RSC 可直接调：不读 localStorage，匿名访客按公开规则读） */
export async function getPublicOwnedModel(
  ownerId: string,
  legacyId: string
): Promise<OwnedModel | undefined> {
  return fetchServerOwnedModel(ownerId, legacyId);
}

/**
 * 分享前置探测：这件在服务器上到底有没有行（批次14）。
 * 假阳性的代价是「链接发出去对方看到 404」，所以分享按钮必须先探再复制；
 * 与页面共用同一个 fetchServerOwnedModel，绝不另写一条 filter（防两侧判定漂移）。
 */
export async function isOwnedModelOnServer(ownerId: string, legacyId: string): Promise<boolean> {
  return (await fetchServerOwnedModel(ownerId, legacyId)) !== undefined;
}

/**
 * 获取虚拟收藏（远程 + 本地副本 + mock 内容，去重合并）。
 * 批次5⑤：photo 文件字段 → cover.url 派生（getVirtualCollectibles 原为全站
 * 唯一漏掉派生的读取端——owned_models 批次3④ 已有；范式同款：原始行取
 * filename，zod 解析后对象已剥 photo 列）。
 */
export async function getVirtualCollectibles(ownerId: string): Promise<VirtualCollectible[]> {
  const remote = await remoteBoot();
  let mine: VirtualCollectible[] = [];
  if (remote) {
    try {
      const rows = await pb().collection("virtual_collectibles").getFullList<Row>({ filter: `ownerId=${q(ownerId)}`, sort: "-created,id", requestKey: rk() });
      mine = rows
        .map((r): VirtualCollectible | null => {
          const parsed = parseRow(virtualCollectibleSchema, withId(r));
          if (!parsed) return null;
          return { ...withPhotos(r, parsed), baseUpdated: String(r.updated ?? "") }; // 批次13④：多图派生（owned_models 同款）
        })
        .filter((v): v is VirtualCollectible => v !== null);
    } catch { mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行（生产展柜只出真实行 + 本地副本）
  const base =
    !remote || demoLocal() ? mockVirtualCollectibles.filter((v) => v.ownerId === ownerId) : [];
  const local = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []).filter(
    (v) => v.ownerId === ownerId && (apiConfig.backend === "mock" || ownerId === sessionUserId())
  );
  return result(mergeById(mine, [...local, ...base]), remote);
}

/**
 * 批次13④：虚拟收藏多图编辑（原 saveVirtualPhoto 单图换封面的多图升级，
 * PhotoEdit 契约与 saveOwnedModel 同款——keep/remove/add + coverIndex 选封面）。
 * mock 种子项（无远程行）先"提升"为真实行再编图（原 saveVirtualPhoto 提升语义保留：
 * serializeVirtual 盖当前会话 ownerId，legacyId=原 id → mergeById 远程压 mock）。
 * 返回更新后的藏品（UI 以返回值刷新状态）；离线/编辑失败返回 null（UI 提示重试）。
 */
export async function saveVirtualPhotos(
  item: VirtualCollectible,
  edit: PhotoEdit,
  coverIndex?: number | null
): Promise<VirtualCollectible | null> {
  if (!(await remoteBoot())) return null;
  if (!edit.add.length && !edit.remove.length) return null; // 未动图：无事可做
  let row = await rowByLegacyId("virtual_collectibles", item.id);
  if (!row) {
    try {
      row = await pb()
        .collection("virtual_collectibles")
        .create<Row & { id: string }>(serializeVirtual(item));
    } catch {
      return null; // 提升失败（弱网等）：不改本地，UI 提示重试
    }
  }
  const updated = await applyPhotoEdit("virtual_collectibles", row.id, edit, "photo", item.baseUpdated || undefined);
  if (!updated) return null;
  const photos = derivePhotoList(updated);
  const chosen =
    typeof coverIndex === "number" && coverIndex >= 0 && photos.length
      ? photos[Math.min(coverIndex, photos.length - 1)]
      : item.cover?.photo
        ? photos.find((p) => p.filename === item.cover.photo) ?? null
        : null;
  const cover: CoverStyle = chosen
    ? { ...item.cover, photo: chosen.filename, url: chosen.url }
    : (() => { const { url: _u, photo: _p, ...rest } = item.cover; return rest; })(); // 预设/全删：清 url+选中键落回渐变
  if (chosen && chosen.filename !== item.cover?.photo) {
    // 选中键回写 cover json 列（重传会重命名文件，旧 photo 键必须刷新）
    try {
      await pb().collection("virtual_collectibles").update(row.id, { cover: coverJson(cover) }, { requestKey: rk() });
    } catch { /* 回写失败：读取端 photos[0] 兜底，不阻断 */ }
  }
  const saved: VirtualCollectible = { ...item, cover, photos };
  const list = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []);
  storageSet(
    storageKeys.virtualCollectibles,
    list.some((v) => v.id === saved.id)
      ? list.map((v) => (v.id === saved.id ? saved : v))
      : [saved, ...list]
  );
  return saved;
}

/** 图片编辑成功后回填本地副本（cover.url/photo + photos 三档；离线兜底路径也能显示） */
function patchLocalModel(item: OwnedModel): OwnedModel {
  const list = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  storageSet(storageKeys.addedModels, list.map((m) => (m.id === item.id ? item : m)));
  return item;
}

/**
 * 新增实体藏品：本地副本立即写入（离线可用），远程创建成功即服务器权威；
 * 两路都失败才抛错（由录入表单的错误态展示，规范 §04.2）。
 * 批次13④：photo 单 File → **File[] 多图**（maxSelect=9，迁移 1793046401）；
 * coverIndex=用户选中的封面在 files 中的索引（MultiPhotoPicker aria-pressed 选择），
 * 上传后服务端 filename 与本地不同名 → 以响应 photos[coverIndex].filename 回写
 * cover.photo（选中键持久化），成功则返回带 photos/cover.url 的最终版本
 * （调用方以返回值入列表，而非传入的原对象）。离线路径照片不上传（本地
 * 副本存渐变占位封面）——联网后编辑重选可补传。
 */
export async function addOwnedModel(
  item: OwnedModel,
  photos?: File[] | null,
  coverIndex = 0,
  requireServer = false
): Promise<OwnedModel> {
  if (item.isPublic) await requirePhone();
  if(photos?.length) await (await import("../cabinetPhotos")).waitForDisplay(photos);
  const existing = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const localOk = !requireServer && storageSet(storageKeys.addedModels, [item, ...existing.filter(m=>m.id!==item.id || m.ownerId!==item.ownerId)]);
  const remote = await remoteBoot();
  let remoteOk = false;
  let rowId = "";
  let uploadedBefore: ModelPhoto[] = [];
  let receipt: Row | undefined;
  const verifyOwner = () => {
    if (requireServer && (!remote || sessionUserId() !== item.ownerId)) throw Error("等待原账号联网");
  };
  verifyOwner();
  if (remote) {
    try {
      const dup = await rowByLegacyId("owned_models", item.id);
      verifyOwner();
      if (requireServer && dup) {
        if (dup.ownerId !== item.ownerId) throw Error("藏品归属不符");
        uploadedBefore = derivePhotoList(dup);
      }
      if (dup) {
        receipt = dup;
        rowId = dup.id; // 幂等：同 legacyId 已存在（重复提交/迁移残留）直接复用
      } else {
        const created = await pb()
          .collection("owned_models")
          .create<Row & { id: string }>(serializeOwnedModel(item));
        receipt = created;
        rowId = created.id;
      }
      remoteOk = true;
    } catch (error) { if (requireServer) throw error; remoteOk = false; }
  }
  verifyOwner();
  let saved = item;
  const files = (photos ?? []).filter((f): f is File => Boolean(f));
  if ((!remoteOk || !rowId) && files.length && (await import("../cabinetPhotos")).hasDirect(files)) throw Error("照片尚未同步，请检查网络后重试");
  if (files.length && remoteOk && rowId) {
    // 断线重试时已写入的照片不能重复提交或覆盖。
    const uploaded = uploadedBefore.length ? { photos: uploadedBefore, row: receipt } : await uploadPhotoMulti("owned_models", rowId, files);
    verifyOwner();
    if (requireServer && uploaded?.photos.length !== files.length) throw Error("照片尚未同步");
    if (uploaded && uploaded.photos.length) {
      const list = uploaded.photos;
      receipt = uploaded.row;
      // coverIndex<0 = 用户选了预设渐变封面（图只进相册不当封面）——不回写 photo 选中键
      const chosen = coverIndex >= 0 ? list[Math.min(coverIndex, list.length - 1)] : null;
      if (chosen) {
        const cover: CoverStyle = { ...item.cover, photo: chosen.filename, url: chosen.url };
        try {
          receipt = await pb().collection("owned_models").update<Row>(rowId, { cover: coverJson(cover) }, { requestKey: rk() });
        } catch (error) { if (requireServer) throw error; /* 选中键回写失败：读取端 photos[0] 兜底，不阻断入库 */ }
        saved = { ...item, cover, photos: list };
      } else {
        saved = { ...item, photos: list };
      }
    }
  }
  if (receipt) saved = patchLocalModel(savedModel(saved, receipt));
  if (!remote) await delay(150); // 纯本地路径模拟提交延迟，让加载态可见
  if (!remoteOk && !localOk) {
    throw new Error("藏品未保存：服务器与本地存储均写入失败，请检查网络或浏览器存储设置后重试");
  }
  if (requireServer) {
    verifyOwner();
    const current = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
    storageSet(storageKeys.addedModels, [saved, ...current.filter(m => m.id !== item.id || m.ownerId !== item.ownerId)]);
  }
  return saved;
}

/**
 * 保存/更新实体藏品（批次3：详情编辑解禁）：本地 upsert（按 id 替换、置顶）+
 * 远程 upsert（按 legacyId 定位，存在则 update 否则 create）。编辑 mock 种子内容
 * （无远程行）时将其"提升"为真实行（legacyId=同 id），序列化器盖当前会话 ownerId。
 * 若该 id 曾被删除（墓碑），编辑即撤销墓碑（重新拥有）。两路都失败才抛错。
 * 批次13④：photo 单 File → PhotoEdit 多图编辑契约（keep/remove/add，core.applyPhotoEdit
 * 三语义路径落地）；**clearPhoto 现存 bug 根治**——旧实现改预设封面后不清远程
 * photo，读取端派生让旧图"复活"；新契约下「删光图」= remove 全部 filename →
 * photo- 轻量路径清空（P-I3c3 实证），选封面=item.cover.photo 键随 JSON upsert 持久化。
 * coverIndex：有新增图时**必传**（重传会重命名 kept 文件，选中键需按响应
 * photos[coverIndex] 刷新；索引指向 [keep..., add...] 终态顺序）。
 */
export async function saveOwnedModel(
  item: OwnedModel,
  edit?: PhotoEdit | null,
  coverIndex?: number | null,
  syncVisibility = false
): Promise<OwnedModel> {
  if (syncVisibility && item.isPublic) await requirePhone();
  // 本地副本也盖当前会话 ownerId（与远程序列化器一致）：编辑 mock 种子项（ownerId=u1）
  // 时若不盖，刷新后 getOwnedModels 按 owner.id 过滤本地行会漏掉它（远程行已盖故不受影响）
  if(edit?.add.length) await (await import("../cabinetPhotos")).waitForDisplay(edit.add);
  let stamped: OwnedModel = { ...item, ownerId: currentOwnerId() };
  const all = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const localOk = !syncVisibility && storageSet(storageKeys.addedModels, [stamped, ...all.filter((m) => m.id !== stamped.id)]);
  const deleted = storageGet<string[]>(storageKeys.deletedModels, []);
  if (deleted.includes(stamped.id)) {
    storageSet(storageKeys.deletedModels, deleted.filter((x) => x !== stamped.id));
  }
  const remote = await remoteBoot();
  let remoteOk = false;
  let rowId = "";
  let baseUpdated = "";
  if (remote) {
    try {
      const existing = await rowByLegacyId("owned_models", stamped.id);
      if (existing) {
        const updRow = await pb().collection("owned_models").update<Row>(existing.id, serializeOwnedModel(stamped), {
          // 基线=打开编辑器时捕获值（审查 P1）：提交时重读 existing.updated 会让旧表单覆盖别设备新修改
          query: { expectedUpdatedAt: stamped.baseUpdated ?? "" },
          requestKey: rk(),
        });
        rowId = existing.id;
        baseUpdated = String(updRow.updated ?? "");
        if (syncVisibility && updRow.isPublic !== stamped.isPublic) throw Error("请刷新后重试");
        stamped = savedModel(stamped, updRow);
      } else {
        const created = await pb()
          .collection("owned_models")
          .create<Row & { id: string }>(serializeOwnedModel(stamped));
        stamped = savedModel(stamped, created);
        rowId = created.id;
      }
      remoteOk = true;
    } catch (err) {
      if (isVersionConflict(err)) throw new Error("这件藏品已在别的设备保存过，请刷新获取最新内容再编辑");
      remoteOk = false;
    }
  }
  if (edit && (!remoteOk || !rowId) && (await import("../cabinetPhotos")).hasDirect(edit.add)) throw Error("照片尚未同步，请检查网络后重试");
  if (syncVisibility && !remoteOk) throw new Error("可见范围未确认，请联网刷新后重试");
  let saved = remoteOk ? patchLocalModel(stamped) : stamped;
  if (edit && (edit.add.length || edit.remove.length) && remoteOk && rowId) {
    const updated = await applyPhotoEdit("owned_models", rowId, edit, "photo", baseUpdated || undefined);
    if (updated) {
      const photos = derivePhotoList(updated);
      // 选中键推导：coverIndex 显式指定（有新增图时必传——重传会重命名 kept 文件）；
      // 未指定则沿用 item.cover.photo 现值（纯删除不重命名，旧键仍有效）；
      // 都没有 = 预设渐变封面（不强写 photos[0]——封面选择是用户意图不是默认值）
      const chosen =
        typeof coverIndex === "number" && coverIndex >= 0 && photos.length
          ? photos[Math.min(coverIndex, photos.length - 1)]
          : stamped.cover?.photo
            ? photos.find((p) => p.filename === stamped.cover.photo) ?? null
            : null;
      const cover: CoverStyle = chosen
        ? { ...stamped.cover, photo: chosen.filename, url: chosen.url }
        : (() => {
            // 预设封面/全删：清派生 url 落回渐变（photo 选中键一并清除）
            const { url: _u, photo: _p, ...rest } = stamped.cover;
            return rest;
          })();
      let receipt = updated;
      if (chosen && chosen.filename !== stamped.cover?.photo) {
        // 重传会重命名 kept 文件（P-I3e）——选中键按响应刷新回 cover json 列
        try {
          receipt = await pb()
            .collection("owned_models")
            .update<Row>(rowId, { cover: coverJson(cover) }, { requestKey: rk() });
        } catch { /* 回写失败：读取端 photos[0] 兜底，不阻断 */ }
      }
      saved = patchLocalModel(savedModel({ ...stamped, cover }, receipt));
    }
    // applyPhotoEdit 失败（kept 拉取失败/弱网）：文本字段已保存、图片编辑未生效——
    // UI 重读列表即见真实状态（不静默假成功，也不抛错连累正文保存）
  }
  if (!remoteOk && !localOk) throw new Error("藏品未保存：服务器与本地存储均写入失败");
  return saved;
}

/** 删除不能沿用编辑的本机兜底。先确认本人云端记录已删除或不存在，再清理副本。 */
export async function deleteOwnedModel(id: string, ownerId: string) {
  const localOnly = apiConfig.backend === "mock";
  if (!id || !ownerId) throw new Error("藏品信息不完整，请刷新后重试");
  if (!localOnly) {
    if (!(await remoteBoot())) throw new Error("无法连接服务器，尚未删除，请联网后重试");
    const checkOwner = () => {
      if (sessionUserId() !== ownerId) throw new Error("账号状态已变化，请重新登录后再试");
    };
    checkOwner();
    // 与 withId 一致。没有 legacyId 的旧记录使用真实 id，同一用户若有歧义则停止。
    const records = pb().collection("owned_models");
    const key = q(id);
    const { items } = await records.getList<Row>(1, 2, {
      filter: `ownerId=${q(ownerId)} && (legacyId=${key} || (legacyId="" && id=${key}))`,
      fields: "id", skipTotal: true, requestKey: rk(),
    }).catch(() => { throw new Error("无法核对云端藏品，请联网后重试"); });
    checkOwner();
    if (items.length > 1) throw new Error("检测到重复藏品编号，已停止删除，请联系管理员");
    if (items.length) {
      const rowId = items[0].id;
      if (typeof rowId !== "string" || !rowId || !await records.delete(rowId, { requestKey: rk() }).catch(() => false)) {
        throw new Error("未能确认云端删除，已保留本机记录，请刷新后重试");
      }
    } else {
      // 列表规则可能把失效身份过滤成 200 空页。验真当前凭据，不能覆盖期间切换的会话。
      const auth = await pb().send<{ record?: { id?: string } }>("/api/collections/users/auth-refresh", {
        method: "POST", requestKey: rk(), query: { fields: "record.id" },
      }).catch(() => null);
      if (auth?.record?.id !== ownerId) throw new Error("无法确认当前账号，已保留本机记录，请重新登录后再试");
    }
    checkOwner();
  }
  const all = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const kept = all.filter(m => m.id !== id || m.ownerId !== ownerId);
  const localOk = kept.length === all.length || storageSet(storageKeys.addedModels, kept);
  // 墓碑只用于屏蔽内置演示数据，不让不同账号的同号藏品被一起隐藏。
  if (localOnly || demoLocal()) {
    const deleted = storageGet<string[]>(storageKeys.deletedModels, []);
    if (!deleted.includes(id) && !storageSet(storageKeys.deletedModels, [...deleted, id])) {
      throw new Error("本机删除标记未保存，请检查存储空间后重试");
    }
  }
  if (!localOk) throw new Error(localOnly ? "本机删除失败，请检查存储空间" : "云端已删除，本机副本未清除，请重试");
  return { ok: true };
}

/** 获取收藏集（远程 + 本地副本去重合并；mock 垫底仅离线/本地演示放行，批次8） */
export async function getCollectionSets(ownerHandle: string): Promise<CollectionSet[]> {
  const remote = await remoteBoot();
  let mine: CollectionSet[] = [];
  if (remote) {
    try {
      const rows = await pb().collection("collection_sets").getFullList<Row>({ filter: `ownerHandle=${q(ownerHandle)}`, sort: "-created,id", requestKey: rk() });
      mine = rows
        .map((r): CollectionSet | null => {
          const parsed = parseRow(collectionSetSchema, withId(r));
          return parsed ? { ...parsed, baseUpdated: String(r.updated ?? "") } : null;
        })
        .filter((x): x is CollectionSet => x !== null);
    } catch { mine = []; }
  }
  // 批次8：mock 垫底仅离线/本地演示放行
  const base =
    !remote || demoLocal() ? mockCollectionSets.filter((s) => s.ownerHandle === ownerHandle) : [];
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).filter(
    (s) => s.ownerHandle === ownerHandle && (apiConfig.backend === "mock" || s.ownerId === sessionUserId())
  );
  return result(mergeById(mine, [...local, ...base]), remote);
}

export async function getCollectionSet(
  ownerHandle: string,
  setId: string
): Promise<CollectionSet | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const row = await pbPublic()
        .collection("collection_sets")
        .getFirstListItem<Row & { id: string }>(`legacyId=${q(setId)} && ownerHandle=${q(ownerHandle)}`, {
          requestKey: rk(),
        })
        .catch(() => null);
      if (row) {
        const parsed = parseRow(collectionSetSchema, withId(row));
        if (parsed) return { ...parsed, baseUpdated: String(row.updated ?? "") };
      }
    } catch { /* 回落本地副本/门控 mock */ }
  }
  // 本地副本（离线创建/编辑未写穿）优先于 mock 兜底——批次8 保留本机副本路径
  const local = storageGet<CollectionSet[]>(storageKeys.userSets, []).find(
    (s) => s.id === setId && s.ownerHandle === ownerHandle
  );
  // result 而非 mockReturn：本机副本命中时若远程可达，那 250ms 模拟延迟是纯白等
  //（posts.getPostById 同款修正）；离线时仍保留延迟以维持演示手感
  if (local?.isPublic && !local.reviewKey && !remote) return result(local, remote);
  // 批次8：生产远程无此集 → undefined（collections/[id] 页 notFound 404）；
  // 离线/本地演示回落 mock（本域无 DB 种子，本地演示靠它渲染）
  if (remote && !demoLocal()) return undefined;
  const found = findSetById(setId);
  return mockReturn(found && found.ownerHandle === ownerHandle ? found : undefined);
}

/** 保存/更新收藏集：本地 upsert + 远程 upsert（按 legacyId 定位） */
export async function saveCollectionSet(set: CollectionSet): Promise<{ ok: boolean; saved: CollectionSet }> {
  if (set.isPublic) await requirePhone();
  const all = storageGet<CollectionSet[]>(storageKeys.userSets, []);
  let saved = set;
  const saveLocal = () => storageSet(storageKeys.userSets, [saved, ...all.filter((s) => s.id !== set.id || s.ownerId !== set.ownerId)]);
  const remote = await remoteBoot();
  let remoteOk = false;
  if (remote) {
    try {
      const existing = await rowByLegacyId("collection_sets", set.id);
      const collection = pb().collection("collection_sets");
      const receipt = existing
        ? await collection.update<Row>(existing.id, serializeSet(set), {
          query: { expectedUpdatedAt: set.baseUpdated ?? "" },
          requestKey: rk(),
        })
        : await collection.create<Row>(serializeSet(set));
      if (receipt.isPublic !== set.isPublic) throw Error("请刷新后重试");
      saved = { ...set, baseUpdated: String(receipt.updated), reviewKey: String(receipt.reviewKey || "") };
      remoteOk = true;
    } catch (err) {
      if (isVersionConflict(err)) throw new Error("这个收藏集已在别的设备保存过，请刷新获取最新内容再编辑");
      remoteOk = false;
    }
  }
  if (!remoteOk && apiConfig.backend !== "mock") throw new Error("收藏集可见范围未确认，请联网刷新后重试");
  if (!saveLocal() && !remoteOk) throw new Error("收藏集未保存：服务器与本地存储均写入失败");
  return { ok: true, saved };
}

/* ---------- M2-b 改件标签（owned_model_parts，迁移 1794700000） ----------
 * 关系链接表：藏品 × 改件（relation 字段，PB 保证目标存在 + cascadeDelete 防孤儿）；
 * 归属靠跨集合规则 ownedModelId.ownerId = 本人（零钩子）；读全公开（条目页反向展要游客可读）。
 * 自由文本兜底行 = modPartId 空 + note 非空（D4：未收录改件也能记一句）。 */
export interface OwnedModTag {
  id: string;
  modPartId: string;
  note: string;
}

export async function listModTagsByRow(rowId: string, strict = false): Promise<OwnedModTag[]> {
  try {
    const res = await pb()
      .collection("owned_model_parts")
      .getList<Row>(1, 100, { filter: `ownedModelId=${q(rowId)}`, requestKey: rk() });
    return (res.items ?? []).map((r) => ({
      id: String(r.id ?? ""),
      modPartId: String(r.modPartId ?? ""),
      note: String(r.note ?? ""),
    }));
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

export async function listModTagsByLegacy(legacyId: string, strict = false): Promise<OwnedModTag[]> {
  if (apiConfig.backend === "mock" && process.env.NEXT_PUBLIC_CABINET_PREVIEW === "1") return [];
  const row = await rowByLegacyId("owned_models", legacyId);
  return row ? listModTagsByRow(row.id, strict) : [];
}

/** 提交后对账同步：想要的 = modPartIds 各一行 + note 非空时一行自由文本。
 *  失败不抛（主记录已保存成功，标签缺了编辑态可补——与效果图补传同纪律），返回布尔供 toast。 */
export async function syncOwnedModTags(legacyId: string, modPartIds: string[], note: string): Promise<boolean> {
  const remote = await remoteBoot();
  if (!remote) return false;
  try {
    const row = await rowByLegacyId("owned_models", legacyId);
    if (!row) return false;
    const wantNote = note.trim();
    const want = new Set(modPartIds);
    const existing = await listModTagsByRow(row.id, true);
    let noteRowKept = false;
    for (const t of existing) {
      const isNote = !t.modPartId;
      const keep = isNote ? wantNote !== "" && t.note === wantNote : want.has(t.modPartId);
      if (!keep) {
        await pb().collection("owned_model_parts").delete(t.id);
        continue;
      }
      if (isNote) noteRowKept = true;
      else want.delete(t.modPartId);
    }
    if (wantNote && !noteRowKept) {
      await pb().collection("owned_model_parts").create({ ownedModelId: row.id, note: wantNote });
    }
    for (const mp of want) {
      await pb().collection("owned_model_parts").create({ ownedModelId: row.id, modPartId: mp });
    }
    return true;
  } catch {
    return false;
  }
}

/** M2-c 反向展：某改件被哪些藏品挂了标签（游客可读面，含自由文本行外的结构化行） */
export interface ModPartInstance {
  id: string;
  name: string;
  cover: CoverStyle | null;
  ownerHandle: string;
  ownerName: string;
}

export async function getModPartInstances(partId: string): Promise<ModPartInstance[]> {
  const remote = await remoteBoot();
  // 无 mock 形态：标签是玩家真实行为数据，离线/演示期就是空，不垫假数据
  if (!remote) return [];
  try {
    const tags = await pb()
      .collection("owned_model_parts")
      .getList<Row>(1, 50, { filter: `modPartId=${q(partId)}`, sort: "-created", requestKey: rk() });
    const rowIds = (tags.items ?? []).map((t) => String(t.ownedModelId ?? "")).filter(Boolean);
    if (rowIds.length === 0) return [];
    const models = await listRows("owned_models", rowIds.map((id) => `id=${q(id)}`).join(" || "), "-created");
    const ownerIds = [...new Set(models.map((m) => String(m.ownerId ?? "")))].filter(Boolean);
    const users = ownerIds.length ? await listRows("users", ownerIds.map((id) => `id=${q(id)}`).join(" || "), "created") : [];
    const userById = new Map(users.map((u) => [String(u.id), u]));
    return models.map((m) => {
      const owner = userById.get(String(m.ownerId ?? ""));
      const coverRaw = m.cover as CoverStyle | string | null;
      const cover = typeof coverRaw === "string" ? (JSON.parse(coverRaw || "null") as CoverStyle | null) : coverRaw;
      return {
        id: String(m.id ?? ""),
        name: String(m.name ?? m.modelName ?? "藏品"),
        cover: cover ?? null,
        ownerHandle: String(owner?.handle ?? ""),
        ownerName: String(owner?.name ?? ""),
      };
    });
  } catch {
    return [];
  }
}

/** 通过关联单独取展台，避免首屏分页截断。排序按关联键，图片与隐私走原有记录 API。 */
export async function getCabinetStage(owner: string): Promise<OwnedModel[]> {
  if (!(await remoteBoot())) return [];
  try {
    const page = await pb().collection("cabinet_stages").getList<{ items: string[]; expand?: { items?: Row[] } }>(1, 1, {
      filter: "owner=" + q(owner), expand: "items", requestKey: rk(), cache: "no-store",
    });
    const stage = page.items[0];
    if (!stage || !Array.isArray(stage.items)) return [];
    const rows = new Map(stage.expand?.items?.map(row => [row.id, row]));
    return stage.items.flatMap(id => {
      const row = rows.get(id);
      if (!row || row.ownerId !== owner || !derivePhotoList(row).length) return [];
      const model = parseRow(ownedModelSchema, withId(row));
      return model ? [withPhotos(row, model)] : [];
    });
  } catch {
    // 旧后端或网络中断时仍可浏览。写入时服务端会核对旧顺序，防止意外覆盖。
    return [];
  }
}

export async function saveCabinetStage(owner: string, previous: string[], ids: string[]) {
  if (!(await remoteBoot()) || currentOwnerId() !== owner) throw new Error("登录后才能同步展台");
  if (ids.some(id => !previous.includes(id))) await requirePhone();
  await pb().send("/api/lemo/cabinet/stage", {
    method: "PUT", body: { previous, ids }, requestKey: rk(),
  });
}

export async function setVirtualVisibility(item: VirtualCollectible, isPublic: boolean) {
  if (isPublic) await requirePhone();
  if (!(await remoteBoot()) || sessionUserId() !== item.ownerId) throw Error("请登录后联网修改");
  const row = await rowByLegacyId("virtual_collectibles", item.id);
  if (!row || row.ownerId !== item.ownerId) throw Error("请刷新藏品后重试");
  const updated = await pb().collection("virtual_collectibles").update<Row>(row.id, { isPublic }, {
    query: { expectedUpdatedAt: item.baseUpdated ?? "" }, requestKey: rk(),
  });
  if (updated.isPublic !== isPublic) throw Error("请刷新后重试");
  return { ...withPhotos(updated, { ...item, isPublic, reviewKey: String(updated.reviewKey || "") }), baseUpdated: String(updated.updated) };
}
