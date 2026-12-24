import { kitLines } from "./kitLines";
import { kitCodes } from "./kitProduct";
import { hasKitTranslation, displayKitTitle, kitNameAliases } from "./kitText";
import { hasTraits, normalizeSearchTerm, searchGroups } from "./searchTerms";
import type { Kit } from "./types";

export const KIT_PAGE_SIZE = 30;
export interface KitQuery {
  keyword: string;
  brand: string;
  grade: string;
  scale: string;
  productType?: string;
  machineCode?: string;
  line?: string;
  newest?: boolean;
  catalog?: boolean;
}

export const fields = ["name", "brand", "grade", "scale", "intro", "machineCode", "productNo", "englishName", "aliases", "jan", "extraBarcodes", "productType", "version"] as const;

export function kitTerms(keyword: string) {
  return keyword.normalize("NFKC").trim()
    .replace(/^树屋(?=世界树|\s|$)/, "寿屋 ")
    .replace(/^兽无侠(?=\s*处刑[者人])/, "寿屋")
    .replace(/^(万代|寿屋)(?=[一-龥a-z])/i, "$1 ")
    .replace(/(^|\s)世界树(?=[一-龥])/, "$1世界树 ")
    .replace(/肥姑妈|肥姑媽|肥古妈|肥姑马/g,"figma")
    .replace(/兵感|冰感工作室/g,"冰感")
    .replace(/蟲系列/g,"虫系列")
    .replace(/\b(MGEX|MG|HG|PG|RG)(?=[\u3400-\u9fff])/gi, "$1 ")
    .replace(/([\u3400-\u9fff])(?=\d+\.\d+)/g, "$1 ")
    .split(/\s+/).filter(Boolean);
}

export function kitGroups(keyword: string) {
  return searchGroups(kitTerms(keyword).join(" "));
}

export function needsKitIndex(keyword: string) {
  return hasTraits(kitGroups(keyword)) || kitTerms(keyword).some(hasKitTranslation);
}

// 分隔字段，避免名称尾字与简介首字拼成一次命中。
export function kitSearchText(kit: Kit, tags: string[] = []) {
  const title = displayKitTitle(kit);
  const lines = kitLines(kit).filter(line => line !== "其他系列");
  // 中文名常含间隔号、空格。只在单个标题内连写，不跨字段拼接。
  const compact = (value: string) => value.replace(/([一-龥])[·・\s]+(?=[一-龥])/g, "$1");
  const titles = new Set([title, kit.localizedName ?? ""].filter(Boolean).flatMap(value => [value, compact(value)]));
  return [...titles, ...kitNameAliases(kit), ...lines, ...fields.map(field => kit[field]), ...tags]
    .map(value => normalizeSearchTerm(value ?? "")).join("\0");
}

export function kitMatcher(query: KitQuery) {
  const groups = kitGroups(query.keyword);
  const barcodes = groups.filter(group => /^\d{13}$/.test(group[0]));
  const terms = groups.filter(group => !barcodes.includes(group)).map(group => group.map(normalizeSearchTerm));
  const brand = query.brand.trim().toLowerCase();
  const scale = query.scale.trim();
  const matchesText = (text: string) => terms.every(group => group.some(word => text.includes(word)));
  return (kit: Kit, text?: string) =>
    (!query.machineCode || kit.machineCode === query.machineCode)
    && (!query.productType || kit.productType === query.productType)
    && (!query.grade || kit.grade === query.grade)
    && (!scale || kit.scale === scale)
    && (!brand || (kit.brand ?? "").toLowerCase().includes(brand))
    && barcodes.every(([term]) => kitCodes(kit).includes(term))
    && (!terms.length || matchesText(text ?? kitSearchText(kit)));
}

export function matchesKit(kit: Kit, query: KitQuery) {
  return kitMatcher(query)(kit);
}

// 发售日期按 ISO 日期降序，缺失日期排末尾；与后端翻页顺序一致。
export function orderKits(rows: Kit[], query: KitQuery) {
  if (query.newest) rows.sort((a,b) => (b.releaseDate || "").localeCompare(a.releaseDate || "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
