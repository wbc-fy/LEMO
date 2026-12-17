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
