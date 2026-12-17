import { kitLines } from "../../kitLines";
import { kitCodes } from "../../kitProduct";
import { derivePhotoList, derivePhotoUrl, isIntentionalMock, q, remoteBoot, rk } from "../core";
import { pb } from "../../pocketbase";
import { kitSchema, parseRows } from "../../schemas";
import { localCatalog } from "./localCatalog";
import type { Kit } from "../../types";

export const KIT_PAGE_SIZE = 30;
export interface KitQuery {
  keyword: string;
  brand: string;
  grade: string;
  scale: string;
  productType?: string;
  machineCode?: string;
  newest?: boolean;
  catalog?: boolean;
}

const fields = ["name", "brand", "grade", "scale", "intro", "machineCode", "productNo", "englishName", "aliases", "jan", "extraBarcodes", "productType", "version"] as const;

export function kitTerms(keyword: string) {
  return keyword.normalize("NFKC").trim()
    .replace(/肥姑妈|肥姑媽|肥古妈|肥姑马/g,"figma")
    .replace(/兵感|冰感工作室/g,"冰感")
    .replace(/蟲系列/g,"虫系列")
    .replace(/\b(MGEX|MG|HG|PG|RG)(?=[\u3400-\u9fff])/gi, "$1 ")
    .replace(/([\u3400-\u9fff])(?=\d+\.\d+)/g, "$1 ")
    .split(/\s+/).filter(Boolean);
}

// PB 的 ~ 遇到 % 时不再自动包裹通配符，用户输入一律按字面量搜索。
function contains(value: string) {
  return q("%" + value.replace(/[\\%_]/g, "\\$&") + "%");
}

export function kitFilter(query: KitQuery) {
  const clauses = kitTerms(query.keyword).map(term => /^\d{13}$/.test(term) ?
    "(jan=" + q(term) + " || extraBarcodes~" + contains(term) + ")" :
    "(" + fields.map(field => field + "~" + contains(term)).join(" || ") + ")");
  if (query.productType) clauses.push("productType=" + q(query.productType));
  if (query.machineCode) clauses.push("machineCode=" + q(query.machineCode));
  if (query.brand.trim()) clauses.push("brand~" + contains(query.brand.trim()));
  if (query.grade) clauses.push("grade=" + q(query.grade));
  if (query.scale.trim()) clauses.push("scale=" + q(query.scale.trim()));
  return clauses.join(" && ");
}

export function matchesKit(kit: Kit, query: KitQuery) {
  return (!query.machineCode || kit.machineCode === query.machineCode)
    && (!query.productType || kit.productType === query.productType)
    && (!query.grade || kit.grade === query.grade)
    && (!query.scale.trim() || kit.scale === query.scale.trim())
    && (kit.brand ?? "").toLowerCase().includes(query.brand.trim().toLowerCase())
    && kitTerms(query.keyword).every(term => /^\d{13}$/.test(term) ? kitCodes(kit).includes(term) : fields.some(field =>
      kit[field]?.toLowerCase().includes(term.toLowerCase())));
}

// 发售日期按 ISO 日期降序，缺失日期排末尾；与后端翻页顺序一致。
function orderKits(rows: Kit[], query: KitQuery) {
  if (query.newest) rows.sort((a,b) => (b.releaseDate || "").localeCompare(a.releaseDate || "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export async function searchKits(query: KitQuery, page: number) {
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("机体库暂不可用");
    // 纯演示机体仍供改件关系选择，不混进商品资料库。
    const rows = (await localCatalog()).filter(kit => (!query.catalog || !!kit.sourceUrl) && matchesKit(kit, query));
    orderKits(rows, query);
    return { items: rows.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
  }
  const result = await pb().collection("kits").getList(page, KIT_PAGE_SIZE, {
    filter: kitFilter(query), sort: query.newest ? "-releaseDate,name,id" : "name,id", requestKey: rk(),
    fields: "id,collectionId,collectionName,name,brand,grade,scale,photo,photoCredit,photoSourceUrl,sourceUrl,productType,machineCode,productNo,releaseDate,version",
  });
  return { items: parseRows(kitSchema, result.items.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row)), total: result.totalItems };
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
  const index = new Map(rows.map(row => [row.id, row]));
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
  return {brand,kits,local};
}

export function brandResults(kits:Kit[],query:KitQuery & {line:string},page:number) {
  const rows=kits.filter(k=>(!query.line || kitLines(k).includes(query.line)) && matchesKit(k,query));
  orderKits(rows, query);
  return {items:rows.slice((page-1)*KIT_PAGE_SIZE,page*KIT_PAGE_SIZE),total:rows.length};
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
