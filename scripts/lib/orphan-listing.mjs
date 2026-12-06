/**
 * 孤儿清理的清单归一化（P2 最后一批 · 复审）。
 *
 * 生产清单来自 `rclone lsjson oss:<bucket>/mod-parts --recursive`，它的 Path 是
 * **相对前缀**（`u1/a.processed.v1-tok.glb`），而真正的对象键是 `mod-parts/u1/...`。
 * 这里只做一件事：把不可信的 JSON 清单归一化成受控对象键，任何越界/绝对路径/
 * 反斜杠/上跳路径一律拒绝，避免"删错桶里别的东西"。
 */

/** @returns {{ ok: boolean, entries: {key: string, size?: number, lastModified?: string}[], rejected: {raw: string, reason: string}[], prefix: string }} */
export function normalizeListing(raw, { bucket = "", prefix = "mod-parts/" } = {}) {
  const rejected = [];
  const entries = [];
  const list = Array.isArray(raw) ? raw : raw?.objects;
  if (!Array.isArray(list)) {
    return { ok: false, entries: [], rejected: [{ raw: "(root)", reason: "listing-not-array" }], prefix };
  }
  const normPrefix = String(prefix || "");
  if (!normPrefix || normPrefix.includes("..") || normPrefix.startsWith("/")) {
    return { ok: false, entries: [], rejected: [{ raw: normPrefix, reason: "bad-prefix" }], prefix };
  }

  for (const row of list) {
    const path = String(row?.Path ?? row?.path ?? row?.key ?? "");
    if (!path) {
      rejected.push({ raw: "", reason: "empty-path" });
      continue;
    }
    /* 清单里的 bucket 字段若出现且与声明不一致 → 整份拒绝（防止拿错桶的清单） */
    const rowBucket = String(row?.Bucket ?? row?.bucket ?? bucket ?? "");
    if (bucket && rowBucket && rowBucket !== bucket) {
      return { ok: false, entries: [], rejected: [{ raw: path, reason: "bucket-mismatch:" + rowBucket }], prefix };
    }
    const unified = path.replace(/\\/g, "/");
    if (unified.includes("\0") || unified.includes("..") || unified.startsWith("/") || /^[a-zA-Z]+:/.test(unified)) {
      rejected.push({ raw: path, reason: "unsafe-path" });
      continue;
    }
    const key = unified.startsWith(normPrefix) ? unified : normPrefix.replace(/\/$/, "") + "/" + unified.replace(/^\//, "");
    if (!key.startsWith(normPrefix)) {
      rejected.push({ raw: path, reason: "outside-prefix" });
      continue;
    }
    const size = Number(row?.Size ?? row?.size ?? row?.bytes);
    entries.push({
      key,
      size: Number.isFinite(size) ? size : undefined,
      lastModified: row?.ModTime ?? row?.modTime ?? row?.LastModified ?? row?.lastModified,
    });
  }
  return { ok: rejected.length === 0, entries, rejected, prefix: normPrefix };
}
