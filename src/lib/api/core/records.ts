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

/** 远程列表查询（单页 200 条足够演示规模） */
export async function listRows(collection: string, filter?: string, sort?: string, fields?: string): Promise<Row[]> {
  const res = await pb()
    .collection(collection)
    .getList<Row>(1, 200, {
      filter: filter ?? "",
      sort: sort ?? "",
      skipTotal: true, // 该辅助函数只返回 items，调用方不消费总数。
      requestKey: rk(),
      ...(fields ? { fields } : {}),
    });
  return res.items;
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
