import type { KitQuery } from "@/lib/api/kits/search";
import type { LibrarySort } from "@/lib/kitDiscovery";
import type { Kit } from "@/lib/types";

export type LibraryQuery = KitQuery & {line:string; sort:LibrarySort; trend:boolean};

export function defaultBrowse(q: LibraryQuery) {
  return !q.trend && !q.keyword && !q.brand && !q.grade && !q.line && !q.scale && !q.productType && !q.sort;
}

export function siteVersions(kit:Kit, rows:Kit[], related:{id:string}[], catalog=rows) {
  const siblings = rows.filter(k => kit.machineCode && kit.machineCode === k.machineCode && k.id !== kit.id);
  const visible = new Map(catalog.map(row => [row.id,row]));
  const seen = new Set([kit.id,...siblings.map(k=>k.id)]);
  const others = related.flatMap(({id})=>{
    if (seen.has(id)) return [];
    seen.add(id);
    return visible.get(id) ?? [];
  });
  return {variants:siblings,others};
}

// 同一组同款栏目适用于档案面板与可分享的标签链接。
export const communitySections = [
  { key:"works", label:"作品", title:"玩家作品" },
  { key:"tutorials", label:"教程", title:"制作教程" },
  { key:"parts", label:"改件", title:"适配改件" },
] as const;
