import { kitsByIds, KIT_PAGE_SIZE } from "@/lib/api/modparts/kitSearch";
import { savesSearches, searchGeneration } from "@/lib/searchPrivacy";
import type { Kit } from "@/lib/types";

type Row = { kit: Kit; until: number };
let recent: { owner: string; generation: number; rows: Map<string, Row> } | undefined;

// 只复用浏览器内最近四页公开档案。候选、筛选、推荐顺序和实时价格仍由各自的数据源决定。
// 不给关联操作、后台编辑或服务端读取使用，也不记录搜索词。
export async function libraryRows(ids: string[], owner: string, generation: number) {
  if (typeof window === "undefined" || !owner || !savesSearches() || generation !== searchGeneration) {
    recent = undefined;
    return kitsByIds(ids, { titles: "page" });
  }
  if (recent?.owner !== owner || recent.generation !== generation) {
    recent = { owner, generation, rows: new Map() };
  }
  const cache = recent.rows;
  const now = Date.now();
  const unique = [...new Set(ids)];
  const found = new Map<string, Kit>();
  for (const id of unique) {
    const saved = cache.get(id);
    if (saved && saved.until > now) found.set(id, saved.kit);
  }
  const missing = unique.filter(id => !found.has(id));
  if (missing.length) {
    const loaded = await kitsByIds(missing, { titles: "page" });
    const until = Date.now() + 30_000;
    for (const kit of loaded) {
      found.set(kit.id, kit);
      // 公开列表中也有未附来源链接的型号，sourceUrl 不是可见性标记。
      if (recent?.rows !== cache || generation !== searchGeneration) continue;
      cache.delete(kit.id);
      cache.set(kit.id, { kit, until });
      if (cache.size > 4 * KIT_PAGE_SIZE) cache.delete(cache.keys().next().value!);
    }
  }
  return unique.flatMap(id => found.get(id) ?? []);
}
