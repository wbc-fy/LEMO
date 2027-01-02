import { kitLines, productLines } from "./kitLines";
import type { Kit } from "./types";

export type ProductTags = { brand: string; productLine: string; kitId: string; name: string };

export function productTags(kit: Kit, name = "", previous = "", line = ""): ProductTags {
  const brand = kit.brand ?? "";
  const lines = kitLines(kit).map(s => brand + " · " + s).filter(s => productLines.includes(s));
  return {
    kitId: kit.id,
    brand,
    productLine: lines.includes(line) ? line : lines[0] ?? "",
    name: name.trim() && name !== previous.slice(0, 60) ? name : kit.name.slice(0, 60),
  };
}

export function changeBrand<T extends ProductTags>(tags: T, brand: string): T {
  return tags.brand === brand ? tags : { ...tags, brand, productLine: "", kitId: "" };
}

export function changeLine<T extends ProductTags>(tags: T, line: string): T {
  if (!line) return { ...tags, productLine: "" };
  return { ...tags, productLine: line, brand: line.split(" · ")[0], kitId: tags.productLine === line ? tags.kitId : "" };
}

// 只撤回原型号自动带入、目前仍一致的字段。用户改过的名称和分类留在表单。
export function detachProduct<T extends ProductTags>(tags: T, previous?: Kit, keepName = false): T {
  if (!previous || previous.id !== tags.kitId) return { ...tags, kitId: "" };
  const original = productTags(previous, "", "", tags.productLine);
  return {
    ...tags, kitId: "",
    name: !keepName && tags.name === original.name ? "" : tags.name,
    brand: tags.brand === original.brand ? "" : tags.brand,
    productLine: tags.productLine === original.productLine ? "" : tags.productLine,
  };
}

// 已入柜的名称和品牌是用户资料。没有字段来源记录时，不根据字符串相等猜测用户意图。
export function editProduct<T extends ProductTags>(current: T, selected?: Kit): T {
  if (!selected) return { ...current, kitId: "", productLine: "" };
  return { ...current, ...productTags(selected, current.name) };
}
