import { catalogCandidates, type KitQuery } from "@/lib/api/kits/search";
import { filterCatalog } from "@/lib/api/kits/budget";
import { orderLibrary, type LibrarySort, type Taste } from "@/lib/kitDiscovery";
import { recommendKits } from "@/lib/kitRecommendations";
import type { ModelFilter } from "@/lib/searchIntent";
import type { Quote } from "@/lib/kitPrices";
import type { Kit } from "@/lib/types";
import type { SiteKitSummary } from "@/lib/api/cabinet/modTags";

export type LibraryQuery = KitQuery & {line:string; sort:LibrarySort; trend:boolean};

export function defaultBrowse(q: LibraryQuery) {
  return !q.trend && !q.keyword && !q.brand && !q.grade && !q.line && !q.scale && !q.productType && !q.sort;
}

export function searchSite(rows: Kit[], keyword:string, literal:boolean, now:number, filter?:ModelFilter, quotes:Quote[] = []) {
  const {catalogRows,kind} = catalogCandidates(rows, {
    keyword:filter?.keyword ?? keyword, literal:!!filter || literal, brand:"", grade:"", scale:"", trend:false,
  });
  const snapshot = filter && filterCatalog(catalogRows,filter,quotes,now);
  const allowed = snapshot && new Set(snapshot.ids);
  const items = catalogRows.filter(k => !allowed || allowed.has(k.id))
    .map(k => ({id:k.id,title:[k.name,snapshot?.labels.get(k.id)].filter(Boolean).join(" · ")}));
  return {items,kind,rows:catalogRows,labels:snapshot?.labels};
}

export function orderSite(rows:Kit[], query:LibraryQuery, taste:Taste & Parameters<typeof recommendKits>[1],
  prices?:{amounts:Record<string,number>;labels:Record<string,string>}, trends?:string[]) {
  const {facets,kind} = catalogCandidates(rows,query,trends);
  const sorted = defaultBrowse(query) ? recommendKits(facets,taste) : query.keyword && !query.sort ? facets
    : orderLibrary(facets,query.sort,taste,prices?.amounts);
  const names = new Map(facets.map(k => [k.id,k.name]));
  const items = sorted.map(({id}) => ({id,title:[names.get(id),prices?.labels[id]].filter(Boolean).join(" · ")}));
  return {items,kind,rows,labels:prices?.labels};
}

export function siteVersions(kit:Kit, rows:Kit[], related:SiteKitSummary[]) {
  const siblings = rows.filter(k => kit.machineCode && kit.machineCode === k.machineCode && k.id !== kit.id)
    .map(k => ({id:k.id,title:k.name}));
  const seen = new Set([kit.id,...siblings.map(k=>k.id)]);
  return {siblings, related:related.filter(k => !seen.has(k.id))};
}
