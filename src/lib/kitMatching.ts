import { kitCodes } from "./kitProduct";
import { hasKitTranslation, displayKitTitle } from "./kitText";
import { hasTraits, matchesGroups, searchGroups } from "./searchTerms";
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
  return hasTraits(kitGroups(keyword)) || hasKitTranslation(keyword);
}

export function kitMatcher(query: KitQuery) {
  const groups = kitGroups(query.keyword);
  const barcodes = groups.filter(group => /^\d{13}$/.test(group[0]));
  const terms = groups.filter(group => !barcodes.includes(group));
  return (kit: Kit, tags: string[] = []) =>
    (!query.machineCode || kit.machineCode === query.machineCode)
    && (!query.productType || kit.productType === query.productType)
    && (!query.grade || kit.grade === query.grade)
    && (!query.scale.trim() || kit.scale === query.scale.trim())
    && (kit.brand ?? "").toLowerCase().includes(query.brand.trim().toLowerCase())
    && barcodes.every(([term]) => kitCodes(kit).includes(term))
    && (!terms.length || matchesGroups(terms, [displayKitTitle(kit), ...fields.map(field => kit[field]), ...tags]));
}

export function matchesKit(kit: Kit, query: KitQuery) {
  return kitMatcher(query)(kit);
}

// 发售日期按 ISO 日期降序，缺失日期排末尾；与后端翻页顺序一致。
export function orderKits(rows: Kit[], query: KitQuery) {
  if (query.newest) rows.sort((a,b) => (b.releaseDate || "").localeCompare(a.releaseDate || "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
