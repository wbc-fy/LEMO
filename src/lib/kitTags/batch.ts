import type { Kit } from "../types";
import { usable, type KitTagSnapshot } from "./model";

// 批量词仅用于检索。版本、来源或品番变动时立即失效，绝不增加图片投票数。
export function batchTerms(kit: Kit, raw: unknown, snapshot: KitTagSnapshot) {
  if (!raw || typeof raw !== "object") return [];
  const row = raw as Record<string, unknown>;
  for (const key of ["brand", "name", "sourceUrl", "productNo", "version"] as const) {
    if (row[key] !== (kit[key] || "")) return [];
  }
  const terms = [row.aliases, row.styles, row.gear];
  if (!terms.every(group => Array.isArray(group) && group.length <= 48)) return [];
  const rejected = snapshot.tags.filter(t => !usable(t)).flatMap(t => [t.label, ...t.aliases]);
  return (terms as unknown[][]).flat().filter((word): word is string =>
    typeof word === "string" && /^[\p{L}\p{N}·☆-]{2,32}$/u.test(word) &&
    !rejected.some(label => word.includes(label)));
}
