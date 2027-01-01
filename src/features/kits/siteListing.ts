import type { KitQuery } from "@/lib/api/kits/search";
import type { LibrarySort } from "@/lib/kitDiscovery";
import type { Kit } from "@/lib/types";
import type { SiteKitSummary } from "@/lib/api/cabinet/modTags";

export type LibraryQuery = KitQuery & {line:string; sort:LibrarySort; trend:boolean};

export function defaultBrowse(q: LibraryQuery) {
  return !q.trend && !q.keyword && !q.brand && !q.grade && !q.line && !q.scale && !q.productType && !q.sort;
}

export function siteVersions(kit:Kit, rows:Kit[], related:SiteKitSummary[]) {
  const siblings = rows.filter(k => kit.machineCode && kit.machineCode === k.machineCode && k.id !== kit.id)
    .map(k => ({id:k.id,title:k.name}));
  const seen = new Set([kit.id,...siblings.map(k=>k.id)]);
  return {siblings, related:related.filter(k => !seen.has(k.id))};
}
