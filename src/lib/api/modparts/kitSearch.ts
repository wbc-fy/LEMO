import { matchesTitle, withKitTitle, type KitTitles } from "../../kitTitles";
import { kitLines } from "../../kitLines";
import { pbGroups } from "../../searchTerms";
import { fields, kitGroups, needsKitIndex, kitMatcher, KIT_PAGE_SIZE, orderKits, type KitQuery } from "../../kitMatching";
export { KIT_PAGE_SIZE, kitTerms, matchesKit, type KitQuery } from "../../kitMatching";
import { derivePhotoList, derivePhotoUrl, isIntentionalMock, q, remoteBoot, rk } from "../core";
import { pb } from "../../pocketbase";
import { kitSchema, parseRows } from "../../schemas";
import { localCatalog } from "./localCatalog";
import type { Kit } from "../../types";

let cachedTitles: { until: number; data: Promise<KitTitles> } | undefined;
function titles(): Promise<KitTitles> {
  if (typeof window === "undefined") return Promise.resolve({});
  if (!cachedTitles || Date.now() >= cachedTitles.until) {
    const data = fetch("/api/kit-titles", { signal: AbortSignal.timeout(2500) })
      .then(async response => response.ok ? await response.json() ?? {} : {})
      .catch(() => ({}));
    cachedTitles = { until: Date.now() + 60_000, data };
  }
  return cachedTitles.data;
}

// PB 的 ~ 遇到 % 时不再自动包裹通配符，用户输入一律按字面量搜索。
function contains(value: string) {
  return q("%" + value.replace(/[\\%_]/g, "\\$&") + "%");
}

export function kitFilter(query: KitQuery) {
  const groups = kitGroups(query.keyword);
  const clauses = pbGroups(groups, 24 - 2 * groups.length).map(group => {
    const [term] = group;
    if (/^\d{13}$/.test(term)) return "(jan=" + q(term) + " || extraBarcodes~" + contains(term) + ")";
    const hits = fields.map(field => field + "~" + contains(term));
    for (const alias of group.filter(word => word !== term)) {
      for (const field of ["name", "intro", "aliases", "englishName"]) hits.push(field + "~" + contains(alias));
    }
    return "(" + hits.join(" || ") + ")";
  });
  if (query.productType) clauses.push("productType=" + q(query.productType));
  if (query.machineCode) clauses.push("machineCode=" + q(query.machineCode));
  if (query.brand.trim()) clauses.push("brand~" + contains(query.brand.trim()));
  if (query.grade) clauses.push("grade=" + q(query.grade));
  if (query.scale.trim()) clauses.push("scale=" + q(query.scale.trim()));
  return clauses.join(" && ");
}

export async function searchKits(query: KitQuery, page: number) {
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("机体库暂不可用");
    // 纯演示机体仍供改件关系选择，不混进商品资料库。
    const matches = kitMatcher(query);
    const live = query.catalog ? await titles() : {};
    const rows = (await localCatalog()).map(kit => withKitTitle(kit, live)).filter(kit => (!query.catalog || !!kit.sourceUrl) && matches(kit));
    orderKits(rows, query);
    return { items: rows.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
  }
  const live = query.catalog ? await titles() : {};
  if (query.catalog && (needsKitIndex(query.keyword) || matchesTitle(query.keyword, live))) {
    const result = await searchIndexedKits(query, page);
    if (result) return result;
  }
  const result = await pb().collection("kits").getList(page, KIT_PAGE_SIZE, {
    filter: kitFilter(query), sort: query.newest ? "-releaseDate,name,id" : "name,id", requestKey: rk(),
    fields: "id,collectionId,collectionName,name,brand,grade,scale,photo,photoCredit,photoSourceUrl,sourceUrl,productType,machineCode,productNo,releaseDate,version",
  });
  return { items: parseRows(kitSchema, result.items.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row)).map(kit => withKitTitle(kit, live)), total: result.totalItems };
}

// 只传查询条件，索引只返回本页公开 ID。档案仍走原 PB 读取和图片派生。
export async function searchIndexedKits(query: KitQuery, page: number) {
  try {
    const response = await fetch("/api/search/kits", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...query, page }), signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return null;
    const { ids, total } = await response.json();
    if (!Array.isArray(ids) || ids.length > KIT_PAGE_SIZE || !Number.isSafeInteger(total) ||
      ids.some(id => typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id))) return null;
    return { items: await kitsByIds(ids), total: total as number };
  } catch {
    // 索引未配置或暂时不可用时，继续查原始文字。
    return null;
  }
}

/** 列表只富化当前页涉及的机体，按调用方顺序返回，最近使用也复用该顺序。 */
export async function kitsByIds(ids: string[]): Promise<Kit[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const rows: Kit[] = [];
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("机体库暂不可用");
    rows.push(...await localCatalog());
  } else {
    for (let i = 0; i < unique.length; i += KIT_PAGE_SIZE) {
      const filter = unique.slice(i, i + KIT_PAGE_SIZE).map(id => "id=" + q(id)).join(" || ");
      const batch = await pb().collection("kits").getList(1, KIT_PAGE_SIZE, { filter, requestKey: rk(), skipTotal: true });
      rows.push(...parseRows(kitSchema, batch.items.map(row => row.photo ? { ...row, photos:derivePhotoList(row), imageUrl: derivePhotoUrl(row,"640x0") } : row)));
    }
  }
  const live = rows.some(row => row.sourceUrl) ? await titles() : {};
  const index = new Map(rows.map(row => [row.id, withKitTitle(row, live)]));
  return unique.flatMap(id => index.get(id) ?? []);
}

// 选厂后只取该厂商的检索字段。先按全量索引分类，再为当前页加载图片及详情。
export async function brandCatalog(brand:string) {
  const local=!(await remoteBoot());
  if (local && !isIntentionalMock()) throw new Error("机体库暂不可用");
  const kits=local
    ? (await localCatalog()).filter(k=>k.brand===brand && !!k.sourceUrl)
    : parseRows(kitSchema,await pb().collection("kits").getFullList({
      filter:"brand="+q(brand),fields:["id","sourceUrl","releaseDate",...fields].join(","),sort:"name,id",requestKey:rk(),
    }));
  const live = await titles();
  return {brand,kits:kits.map(kit => withKitTitle(kit, live)),local};
}

export function filterBrandKits(kits: Kit[], query: KitQuery & { line: string }) {
  const matches = kitMatcher(query);
  const rows=kits.filter(k=>(!query.line || kitLines(k).includes(query.line)) && matches(k));
  orderKits(rows, query);
  return rows;
}

export function brandResults(kits: Kit[], query: KitQuery & { line: string }, page: number) {
  const rows = filterBrandKits(kits, query);
  return { items: rows.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
}

// 追踪厂商仅拉取索引字段。一次读取多个厂商，不为每款模型请求详情。
export async function watchedKits(brands: string[], ids: string[]): Promise<Kit[]> {
  if (!brands.length && !ids.length) return [];
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("资料库暂不可用");
    return (await localCatalog(true)).filter(k => ids.includes(k.id) || (k.sourceUrl && brands.includes(k.brand ?? "")));
  }
  const clauses = [...brands.map(b => "brand=" + q(b)), ...ids.map(id => "id=" + q(id))];
  const kits = new Map<string, Kit>();
  for (let i = 0; i < clauses.length; i += KIT_PAGE_SIZE) {
    const rows = await pb().collection("kits").getFullList({
      filter: clauses.slice(i, i + KIT_PAGE_SIZE).join(" || "), requestKey: rk(),
      fields: "id,name,brand,productNo,releaseDate,productType,scale,grade,collectionId,collectionName,photo,photoCredit,photoSourceUrl",
      sort: "-created,id",
    });
    for (const k of parseRows(kitSchema, rows.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row))) kits.set(k.id,k);
  }
  return [...kits.values()];
}
