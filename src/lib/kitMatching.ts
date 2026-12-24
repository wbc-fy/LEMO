import { kitLines } from "./kitLines";
import { kitCodes } from "./kitProduct";
import { hasKitTranslation, displayKitTitle, kitNameAliases } from "./kitText";
import { hasTraits, normalizeSearchTerm } from "./searchTerms";
import { codeTerm, gradeTerm, kitGroups, kitIntent, kitTerms, normalizeCodes, regularTerm, specialEdition, versionTerm } from "./kitQuery";
export { kitTerms, kitGroups } from "./kitQuery";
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
  literal?: boolean;
}

export const fields = ["name", "brand", "grade", "scale", "intro", "machineCode", "productNo", "englishName", "aliases", "jan", "extraBarcodes", "productType", "version"] as const;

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
  const identifiers = new Set<string>();
  for (const value of [kit.name, kit.englishName, kit.machineCode, kit.productNo, kit.aliases]) {
    if (!value) continue;
    const normalized = normalizeCodes(value);
    if (normalized !== value) identifiers.add(normalized);
  }
  return [...titles, ...kitNameAliases(kit), ...lines, ...identifiers, ...fields.map(field => kit[field]), ...tags]
    .map(value => normalizeSearchTerm(value ?? "")).join("\0");
}

// 型号、等级、比例、版本按独立字段或完整词匹配，不能从简介、相邻编号里凑出一款。
export function kitConditions(keyword: string) {
  // 完整商品名可能含有排除符、等级或版本。仅当整段等于名称时按字面匹配。
  const raw = normalizeSearchTerm(keyword);
  // 扫码必须核对条码字段，即便有人把数字直接写进商品名。
  const literal = /^\d{13}$/.test(raw) ? "" : raw;
  function fullTitle(kit: Kit, text: string) {
    if (!literal || !text.includes(literal)) return false;
    const title = displayKitTitle(kit);
    return [kit.name, kit.englishName, kit.localizedName, title, title.split(" · ")[0]]
      .some(value => value && normalizeSearchTerm(value) === literal);
  }
  const { positive, excluded } = kitIntent(keyword);
  const groups = kitGroups(positive).map(group => group.map(normalizeSearchTerm));
  const required: ((kit: Kit, text: string) => boolean)[] = [];
  const words: string[][] = [];
  for (const group of groups) {
    const term = group[0];
    if (/^\d{13}$/.test(term)) required.push(kit => kitCodes(kit).includes(term));
    else if (regularTerm.test(term)) required.push(kit => !specialEdition.test(kit.name + " " + displayKitTitle(kit) + " " + (kit.version ?? "")));
    else if (gradeTerm.test(term)) {
      const grade = new RegExp("\\b" + term + "(?:uc|ce|ac|fc|aw|ibo)?\\b", "i");
      required.push(kit => kit.grade && kit.grade !== "other" ? kit.grade.toLowerCase() === term : grade.test(kit.name));
    } else if (versionTerm.test(term) || codeTerm.test(term) || /^1\/\d+$/.test(term)) {
      const version = versionTerm.test(term);
      const boundary = version ? "(?:^|[^0-9.])" : "(?:^|[^a-z0-9])";
      const exact = new RegExp(boundary + term.replace(".", "\\.") + "(?![a-z0-9])", "i");
      required.push((kit, text) => text.includes(term) && exact.test(normalizeCodes([kit.name, kit.englishName, kit.machineCode, kit.productNo,
        kit.version, kit.scale, kit.aliases, kit.localizedName, codeTerm.test(term) && !kit.machineCode ? kit.intro : ""].join("\0")).replace(/ver\.(?=\d)/gi, "ver ")));
    } else words.push(group);
  }
  return {
    groups, words, fullTitle,
    allowed: (kit: Kit, text: string) => (!keyword.trim() || !!positive) &&
      required.every(test => test(kit, text)) && excluded.every(term => !text.includes(term)),
  };
}

export function kitMatcher(query: KitQuery) {
  const { allowed, words, fullTitle } = kitConditions(query.keyword);
  const brand = query.brand.trim().toLowerCase();
  const scale = query.scale.trim();
  return (kit: Kit, text?: string) => {
    if ((query.machineCode && kit.machineCode !== query.machineCode)
      || (query.productType && kit.productType !== query.productType)
      || (query.grade && kit.grade !== query.grade)
      || (scale && kit.scale !== scale)
      || (brand && !(kit.brand ?? "").toLowerCase().includes(brand))) return false;
    if (!query.keyword) return true;
    const value = text ?? kitSearchText(kit);
    return fullTitle(kit, value) || allowed(kit, value) && words.every(group => group.some(word => value.includes(word)));
  };
}

export function matchesKit(kit: Kit, query: KitQuery) {
  return kitMatcher(query)(kit);
}

// 发售日期按 ISO 日期降序，缺失日期排末尾；与后端翻页顺序一致。
export function orderKits(rows: Kit[], query: KitQuery) {
  if (query.newest) rows.sort((a,b) => (b.releaseDate || "").localeCompare(a.releaseDate || "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
