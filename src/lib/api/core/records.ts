import type { RecordListOptions } from "pocketbase";
import { apiConfig } from "../../config";
import { pb } from "../../pocketbase";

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
export type Row = Record<string, unknown>;

/** PB filter 字符串安全引号（转义反斜杠与双引号） */
export function q(v: string): string {
  return `"${String(v).replace(/[\\"]/g, "\\$&")}"`;
}

/** 远程行 → 前端行：legacyId（客户端稳定 ID）映射回 id */
export function withId(row: Row): Row {
  const legacy = row.legacyId;
  return typeof legacy === "string" && legacy ? { ...row, id: legacy } : row;
}

/** 按 id 合并去重（primary 优先在前：用户新数据置顶，mock 内容垫底） */
export function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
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
export function rk(): string {
  return `lemo_${Math.random().toString(36).slice(2)}`;
}

/** 读操作只接收查询参数；可见范围、分页尺寸与异常降级由业务调用方决定。 */
type ReadOptions = Pick<RecordListOptions, "fields" | "expand" | "cache" | "signal" | "requestKey">;
type ListOptions = ReadOptions & Pick<RecordListOptions, "filter" | "sort">;

function readOptions<T extends ReadOptions>(options: T) {
  return { ...options, requestKey: options.requestKey === undefined ? rk() : options.requestKey };
}

/** 真实主键读取。404 和其他失败交给调用方，业务编号另走明确的归属与重号校验。 */
export async function getById<T = Row>(collection: string, id: string, options: ReadOptions = {}, client = pb()) {
  return client.collection(collection).getOne<T>(id, readOptions(options));
}

/** 需要总数的页面保留服务端实际页号、页大小和总页数。 */
export async function listPage<T = Row>(
  collection: string, page: number, perPage: number, options: ListOptions = {}, client = pb(),
) {
  return client.collection(collection).getList<T>(page, perPage, readOptions(options));
}

/** 只取前 limit 条，不查总数。适合预览和仅需两条的重号探测。 */
export async function listPreview<T = Row>(
  collection: string, limit: number, options: ListOptions = {}, client = pb(),
): Promise<T[]> {
  const result = await client.collection(collection).getList<T>(1, limit, {
    ...readOptions(options), skipTotal: true,
  });
  return result.items;
}

/** 只请求最小投影。查询失败必须上抛，以便调用方区分无数据和不可用。 */
export async function countRows(collection: string, filter = "", client = pb()): Promise<number> {
  const page = await listPage(collection, 1, 1, { filter, fields: "id" }, client);
  return page.totalItems;
}

/** 兼容原有首批 200 条的调用。新代码显式选择预览、分页或完整目录。 */
export function listRows(collection: string, filter = "", sort = "", fields?: string): Promise<Row[]> {
  return listPreview(collection, 200, { filter, sort, ...(fields ? { fields } : {}) });
}

/** 完整目录按真实行 id 决胜并去重。任何一页失败都向上传递，避免把残缺目录当作全量。 */
export async function listAllRows(collection: string, filter = "", sort = "id"): Promise<Row[]> {
  const source = pb().collection(collection);
  const stableSort = sort.split(",").some((key) => /^[+-]?id$/.test(key.trim()))
    ? sort : [sort, "id"].filter(Boolean).join(",");
  const rows = new Map<string, Row>();
  const pageSize = 200;
  for (let page = 1; ; page++) {
    const result = await source.getList<Row>(page, pageSize, {
      filter, sort: stableSort, skipTotal: true, requestKey: rk(),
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
    return await pb()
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
  return pb()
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
