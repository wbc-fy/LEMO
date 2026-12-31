import { collectionSide, sharedAccount } from "./site-routing";
import type { RecordListOptions } from "pocketbase";
import { apiConfig } from "../../config";
import { pb, toolPb } from "../../pocketbase";

import { q, readOptions, rk, type Row } from "@lemo/api-client/records";

export { q, rk, type Row };

export function dataClient(collection: string) {
  return sharedAccount && collectionSide(collection, "site") === "tools" ? toolPb() : pb();
}
export { withId, mergeById, isUniqueConflict } from "@lemo/api-client/records";

/* ---------- 内部工具（mock 回落路径） ---------- */

/** 模拟网络延迟（仅 mock 回落路径使用） */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 统一的 mock 返回：延迟 + 深拷贝，避免调用方意外修改原始数据 */
export async function mockReturn<T>(data: T): Promise<T> {
  if (apiConfig.mockLatencyMs > 0) await delay(apiConfig.mockLatencyMs);
  // structuredClone 在目标浏览器不可用时降级为直接返回（数据只读为主，风险低）
  try {
    return typeof structuredClone === "function" ? structuredClone(data) : data;
  } catch {
    return data;
  }
}

/** 远程模式直接返回（无人为延迟）；mock 模式保留模拟延迟与深拷贝 */
export async function result<T>(data: T, remote: boolean): Promise<T> {
  return remote ? data : mockReturn(data);
}

/**
 * mock 数据的深拷贝出口，**不带模拟延迟**。
 * 给"数据本来就打包在 JS 里、却仍走 mockReturn"的静态目录用（build.ts 的型号库/
 * 成就表）：那里模拟网络毫无意义，用户却每次进页面都白等 `mockLatencyMs`（250ms）。
 * 深拷贝必须保留——少了它，消费方一改返回值就污染全局 mock 源，下次读到脏数据。
 */
export async function mockClone<T>(data: T): Promise<T> {
  try {
    return typeof structuredClone === "function" ? structuredClone(data) : data;
  } catch {
    return data;
  }
}

/* ---------- 内部工具（远程路径） ---------- */
/** 读操作只接收查询参数；可见范围、分页尺寸与异常降级由业务调用方决定。 */
type ReadOptions = Pick<RecordListOptions, "fields" | "expand" | "cache" | "signal" | "requestKey">;
type ListOptions = ReadOptions & Pick<RecordListOptions, "filter" | "sort">;

/** 真实主键读取。404 和其他失败交给调用方，业务编号另走明确的归属与重号校验。 */
export async function getById<T = Row>(collection: string, id: string, options: ReadOptions = {}, client = dataClient(collection)) {
  return client.collection(collection).getOne<T>(id, readOptions(options));
}

/** 需要总数的页面保留服务端实际页号、页大小和总页数。 */
export async function listPage<T = Row>(
  collection: string, page: number, perPage: number, options: ListOptions = {}, client = dataClient(collection),
) {
  return client.collection(collection).getList<T>(page, perPage, readOptions(options));
}

/** 只取前 limit 条，不查总数。适合预览和仅需两条的重号探测。 */
export async function listPreview<T = Row>(
  collection: string, limit: number, options: ListOptions = {}, client = dataClient(collection),
): Promise<T[]> {
  const result = await client.collection(collection).getList<T>(1, limit, {
    ...readOptions(options), skipTotal: true,
  });
  return result.items;
}

/** 只请求最小投影。查询失败必须上抛，以便调用方区分无数据和不可用。 */
export async function countRows(collection: string, filter = "", client = dataClient(collection)): Promise<number> {
  const page = await listPage(collection, 1, 1, { filter, fields: "id" }, client);
  return page.totalItems;
}

/** 兼容原有首批 200 条的调用。新代码显式选择预览、分页或完整目录。 */
export function listRows(collection: string, filter = "", sort = "", fields?: string): Promise<Row[]> {
  return listPreview(collection, 200, { filter, sort, ...(fields ? { fields } : {}) });
}

/** 完整目录按真实行 id 决胜并去重。任何一页失败都向上传递，避免把残缺目录当作全量。 */
export async function listAllRows(collection: string, filter = "", sort = "id", siteCatalog = false): Promise<Row[]> {
  if (siteCatalog && (!sharedAccount || collection !== "kits")) throw Error("本站型号目录不可用");
  const source = (siteCatalog ? pb() : dataClient(collection)).collection(collection);
  const stableSort = sort.split(",").some((key) => /^[+-]?id$/.test(key.trim()))
    ? sort : [sort, "id"].filter(Boolean).join(",");
  const rows = new Map<string, Row>();
  const pageSize = 200;
  for (let page = 1; ; page++) {
    const result = await source.getList<Row>(page, pageSize, {
      filter, sort: stableSort, skipTotal: true, requestKey: rk(), ...(siteCatalog ? {query:{siteCatalog:"1"}} : {}),
    });
    const before = rows.size;
    for (const row of result.items) {
      if (typeof row.id !== "string" || !row.id) throw new Error("目录记录缺少标识");
      if (!rows.has(row.id)) rows.set(row.id, row);
    }
    if (result.items.length < (result.perPage || pageSize)) return [...rows.values()];
    if (rows.size === before) throw new Error("目录分页重复，请刷新后重试");
  }
}

/** 仅按 PB 主键分批查关联行，避免超长过滤器。按输入首次出现的顺序返回，跳过已删除的记录。 */
export async function listRowsByIds(collection: string, ids: readonly string[], fields?: string): Promise<Row[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  const projection = fields && !fields.split(",").includes("id") ? `id,${fields}` : fields;
  const rows: Row[] = [];
  const batchSize = 25;
  for (let offset = 0; offset < unique.length; offset += batchSize) {
    const batch = unique.slice(offset, offset + batchSize);
    const filter = `(${batch.map((id) => `id=${q(id)}`).join(" || ")})`;
    const found = await listRows(collection, filter, "", projection);
    const byId = new Map(found.map((row) => [row.id, row]));
    for (const id of batch) {
      const row = byId.get(id);
      if (row) rows.push(row);
    }
  }
  return rows;
}

/** 按 legacyId 查一行；仅记录不存在时返回 null。
 *  ⚠️ legacyId 索引是非唯一索引（迁移 1792343520）：存量重复时本函数取任意首行，
 *  **写/删路径不得直接用**——用 rowByLegacyIdUnique 或按真实行 id 定位。 */
export async function rowByLegacyId(
  collection: string,
  legacyId: string
): Promise<(Row & { id: string }) | null> {
  try {
    return await dataClient(collection)
      .collection(collection)
      .getFirstListItem<Row & { id: string }>(`legacyId=${q(legacyId)}`, { requestKey: rk() });
  } catch (err) {
    if ((err as { status?: number })?.status === 404) return null;
    throw err;
  }
}

/** 同一 legacyId 命中多行时的显式错误：宁可停手，也不在歧义上误改/误删。 */
export class AmbiguousLegacyIdError extends Error {
  constructor(
    readonly collection: string,
    readonly legacyId: string,
    readonly count: number
  ) {
    super(`检测到 ${count} 条记录共用同一旧 ID（${collection} / ${legacyId}），已停止操作以免误改误删。`);
    this.name = "AmbiguousLegacyIdError";
  }
}

/** 按 legacyId 取全部远程行（管理操作定位真实记录；不吞错）。 */
export async function rowsByLegacyId(collection: string, legacyId: string): Promise<(Row & { id: string })[]> {
  return dataClient(collection)
    .collection(collection)
    .getFullList<Row & { id: string }>({ filter: `legacyId=${q(legacyId)}`, requestKey: rk() });
}

/** 唯一行定位：0 行 → null，1 行 → 该行，多行 → AmbiguousLegacyIdError（写/删前置闸门）。 */
export async function rowByLegacyIdUnique(
  collection: string,
  legacyId: string
): Promise<(Row & { id: string }) | null> {
  const rows = await rowsByLegacyId(collection, legacyId);
  if (rows.length > 1) throw new AmbiguousLegacyIdError(collection, legacyId, rows.length);
  return rows[0] ?? null;
}
