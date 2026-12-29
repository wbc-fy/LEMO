import "server-only";
import { configuredRoutes } from "../api/core/site-routing";
import { createHash } from "node:crypto";

export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

// 一行对应一个发行版本。商品名、机体编号和别名是检索信息，不参与主键生成。
export type MasterRow = Record<string, string>;
const core = [
  "id", "updated", "name", "brand", "grade", "scale", "productType", "productNo",
  "priceJpy", "machineCode", "version", "englishName", "aliases", "jan", "janUrl",
  "releaseDate", "intro", "sourceUrl",
];
const siteFields = [...core, "extraBarcodes", "photo", "photoCredit", "collectionId", "collectionName"];
const realId = /^[a-z0-9]{15}$/;

// 图库和人工标签沿用各自已发布的身份规则。修订号变化只要求重建索引，不等同于换版。
export function editionKeys(row: MasterRow) {
  const identity = [row.id, row.name, row.brand, row.productNo || ""];
  return {
    identityHash: hash(JSON.stringify(identity)),
    tagEdition: hash(JSON.stringify([...identity, row.version || ""])),
  };
}

export function catalogVersion(rows: MasterRow[]) {
  return hash(JSON.stringify(rows.map(row => [row.id, row.updated])));
}

/** 回源时只接受固定投影和校验过的主键。知识引用必须保留来源约束，站内也展示无来源的档案。 */
export function readMaster(
  base: string, scope: "site" | "knowledge", signal: AbortSignal,
  selection: "full" | "revisions" | readonly string[] = "full",
) {
  const filters = scope === "knowledge" ? ['sourceUrl != ""'] : [];
  if (typeof selection !== "string") {
    if (!selection.length || selection.length > 50 || !selection.every(id => realId.test(id)))
      throw Error("型号批次无效");
    filters.push("(" + selection.map(id => 'id="' + id + '"').join(" || ") + ")");
  }
  const fields = scope === "site" ? siteFields : core;
  return pages(base, "kits", selection === "revisions" ? "id,updated" : fields.join(","), filters.join(" && "), signal);
}

// 匿名读取与网站一致的公开集合，严禁转发聊天用户的凭证。
export async function pages(
  base: string,
  collection: "kits" | "mod_parts",
  columns: string,
  filter: string,
  signal: AbortSignal,
) {
  const all: MasterRow[] = [];
  let expected = -1;
  for (let page = 1; page <= 100; page++) {
    const params = new URLSearchParams({
      fields: columns,
      filter,
      sort: "id",
      page: String(page),
      perPage: "1000",
    });
    const res = await fetch(
      base + "/api/collections/" + collection + "/records?" + params,
      { cache: "no-store", redirect: "error", signal },
    );
    if (!res.ok) throw Error("公开目录不可用");
    const data = await res.json();
    if (expected < 0) expected = data.totalItems;
    if (
      !Number.isInteger(expected) ||
      data.totalItems !== expected ||
      !Array.isArray(data.items)
    )
      throw Error("分页快照已变化");
    for (const row of data.items) {
      // 兼容数字修订的目录快照，进入索引后统一按字符串比较。
      const updated = Number.isSafeInteger(row?.updated) && row.updated > 0
        ? String(row.updated) : row?.updated;
      if (
        typeof row?.id !== "string" || !realId.test(row.id) ||
        typeof updated !== "string" || !updated.trim() ||
        (all.length && row.id <= all[all.length - 1].id)
      )
        throw Error("目录标识无效");
      all.push(updated === row.updated ? row : { ...row, updated });
    }
    if (all.length === expected) return all;
    if (!data.items.length) break;
  }
  throw Error("公开目录不完整");
}

export function publicBase(scope: "kits" | "site" = "kits") {
  // 匿名型号目录来自工具库。改件、站点凭据和用户数据不得随目录迁往工具端。
  if (scope === "kits") {
    const routes = configuredRoutes();
    if (routes) return routes.pb.tools;
  }
  const base = process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  if (!base) throw Error("未配置公开数据服务");
  return base;
}
