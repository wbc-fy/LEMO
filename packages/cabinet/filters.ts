import type { CabinetSortDir } from "@lemo/api-client/domain";
export type { CabinetSortDir };

/**
 * 公开展柜分页条件。同站由服务端过滤，跨站只使用排序白名单，筛选在本机遍历分页结果。
 *
 * 为什么必须覆盖全柜：分页后客户端只握有当前页，`filteredModels` 在页内过滤会出现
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

/** 旧的单选状态与多选条件同时生效。无效状态和同站查询一样忽略。 */
export function modelFilters(query: CabinetPageQuery) {
  const status = query.status?.trim();
  return {
    status: status && CABINET_STATUS_VALUES.has(status) ? status : undefined,
    statuses: query.statuses?.filter(value => CABINET_STATUS_VALUES.has(value)) ?? [],
    brands: query.brands ?? [],
    tags: query.tags ?? [],
  };
}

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
  const key = signed ? raw.slice(1) : raw;
  if (!Object.hasOwn(table, key)) return fallback;
  const hit = table[key];
  if (!hit) return fallback;
  const desc = sortDir ? sortDir !== "asc" : signed;
  return desc ? hit.desc : hit.asc;
}

/** 输入转义沿用应用已有的 PB 引号实现，包内不持有客户端或用户凭据。 */
export function cabinetQueries(q: (value: string) => string) {
  /** 实体藏品 filter：ownerId 恒有；状态与关键词按白名单拼成合取式。
   *  ⚠️ 关键词只搜**公开可读**三列：note / buildLog 是隐藏字段（cabinetprivacy 钩子
   *  仅向本人序列化），拼进公开路径 filter 等于把私密备注变成"关键词探测"信道。 */
  function ownedModelFilter(ownerId: string, query: CabinetPageQuery, legacy = false): string {
    const parts = [`ownerId=${q(ownerId)}`];
    const { status, statuses, brands, tags } = modelFilters(query);
    if (status) parts.push(`status=${q(status)}`);
    const groups = [
      statuses.map(value => `status=${q(value)}`),
      brands.map(value => `brand=${q(value)}`),
      tags.map(value => `modelName~${q(value)} || craftNote~${q(value)}` + (legacy ? "" : ` || productLine~${q(value)}`)),
    ];
    for (const group of groups) if (group?.length) parts.push("(" + group.join(" || ") + ")");
    const kw = (query.q ?? "").trim();
    if (kw) {
      const like = q(kw); // q() 转义反斜杠与双引号：用户输入拼不出越权 filter 分支
      parts.push(`(modelName~${like} || brand~${like} || craftNote~${like}${legacy ? "" : ` || productLine~${like}`})`);
    }
    return parts.join(" && ");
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

  function ownedQuery(ownerId: string, query: CabinetPageQuery, legacy: boolean) {
    return {
      filter: ownedModelFilter(ownerId, query, legacy),
      sort: cabinetSort(CABINET_SORTS, DEFAULT_CABINET_SORT, query.sortKey, query.sortDir),
    };
  }

  function virtualQuery(ownerId: string, query: CabinetPageQuery) {
    return {
      filter: virtualFilter(ownerId, query),
      sort: cabinetSort(VIRTUAL_SORTS, DEFAULT_VIRTUAL_SORT, query.sortKey, query.sortDir),
    };
  }

  function setQuery(handle: string, query: CabinetPageQuery) {
    return { filter: collectionSetFilter(handle, query), sort: COLLECTION_SET_SORT };
  }

  return { ownedQuery, virtualQuery, setQuery };
}
