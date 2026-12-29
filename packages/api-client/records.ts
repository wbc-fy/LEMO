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

export function readOptions<T extends object>(options: T & { requestKey?: string | null }) {
  return { ...options, requestKey: options.requestKey === undefined ? rk() : options.requestKey };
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
