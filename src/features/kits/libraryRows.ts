import { kitsByIds, KIT_PAGE_SIZE } from "@/lib/api/modparts/kitSearch";
import { savesSearches, searchGeneration } from "@/lib/searchPrivacy";
import type { CatalogTitles } from "@/lib/kitCatalog";
import { withKitTitle } from "@/lib/kitTitles";
import type { Kit } from "@/lib/types";

type Row = { kit: Kit; until: number };
let recent: { owner: string; generation: number; rows: Map<string, Row> } | undefined;

// 只复用浏览器内最近四页公开档案。候选、筛选、推荐顺序和实时价格仍由各自的数据源决定。
// 不给关联操作、后台编辑或服务端读取使用，也不记录搜索词。
export async function libraryRows(ids: string[], owner: string, generation: number, snapshot?: CatalogTitles) {
  // 推荐顺序可保留到离开页面，译名过期后的新页则按原协议读取。
  const titles = snapshot && Date.now() < snapshot.until ? snapshot.entries : undefined;
  // 目录快照只省掉译名请求。仍按当页档案的名称、厂商和来源核对，刷新时先撤下旧译名。
  function translate(kit: Kit) {
    if (!titles) return kit;
    const { localizedName, ...original } = kit;
    return withKitTitle(localizedName ? original : kit, titles);
  }
  async function read(keys: string[]) {
    const rows = await kitsByIds(keys, { titles: titles ? "none" : "page" });
    return titles ? rows.map(translate) : rows;
  }
  if (typeof window === "undefined" || !owner || !savesSearches() || generation !== searchGeneration) {
    recent = undefined;
    return read(ids);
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
    if (saved && saved.until > now) {
      saved.kit = translate(saved.kit);
      found.set(id, saved.kit);
    }
  }
  const missing = unique.filter(id => !found.has(id));
  if (missing.length) {
    const loaded = await read(missing);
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
