import { apiConfig } from "../../config";
import { brandOrigin } from "../../knowledge/origin";
import { currentHour, dailyLowest, dateLabel, dayStart, markets, type Quote } from "../../kitPrices";
import type { ModelFilter } from "../../searchIntent";
import type { Kit } from "../../types";
import { siteKit } from "@lemo/cabinet/links";
import { KIT_PAGE_SIZE, kitsByIds, combinedCandidates } from "./search";
import { listDayQuotes, listSiteDayQuotes } from "./prices";

// 只在有筛选条件时建立整次查询的快照。先按版本和报价过滤，再按相关度分页。
export function filterCatalog(rows: { id: string; releaseDate?: string; brand?: string }[], filter: ModelFilter, quotes: Quote[], now: number) {
  const prices = dailyLowest(quotes, now);
  const today = dateLabel(now);
  const start = dateLabel(dayStart(now) - 29 * 24);
  const labels = new Map<string, string>();
  const ids: string[] = [];
  let missing = 0;
  let candidates = 0;
  for (const row of rows) {
    if (filter.origin && brandOrigin(row.brand ?? "") !== filter.origin) continue;
    const date = row.releaseDate?.slice(0, 10);
    if (filter.recent && (!date || date.length !== 10 || date < start || date > today)) continue;
    candidates++;
    const details = [];
    if (filter.budget) {
      const offer = prices[row.id];
      if (!offer) { missing++; continue; }
      if (offer.cents < filter.budget.min || offer.cents > filter.budget.max) continue;
      details.push("¥" + (offer.cents / 100).toFixed(2) + " · " + markets[offer.market] + "参考价");
    }
    if (filter.recent) details.push(date + " 发售");
    ids.push(row.id);
    labels.set(row.id, details.join(" · "));
  }
  return { ids, labels, missing, candidates };
}

// 同一搜索页连续改预算时复用公开报价，五分钟后重新读取，失败立即允许重试。
export function createQuoteReader() {
  let cached: { stamp: number; task: Promise<Quote[]> } | undefined;
  return (now: number) => {
    const stamp = Math.floor(Date.now() / 300000);
    if (cached?.stamp === stamp) return cached.task;
    const task = listDayQuotes(now);
    cached = { stamp, task };
    task.catch(() => { if (cached?.task === task) cached = undefined; });
    return task;
  };
}

type Candidates = Awaited<ReturnType<typeof combinedCandidates>>;
export type FilteredSearch = ReturnType<typeof filterCatalog> & Partial<Pick<Candidates, "kind" | "hints" | "partial">>;

// 普通搜索和配件组合词复用同一个授权目录。两边合并后只过滤、计数和分页一次。
// 本站行情不进入共享报价缓存。任一来源报价不可用时，不能将它的商品算成「暂无报价」。
export async function prepareSearch(
  keyword: string, literal: boolean, filter: ModelFilter | undefined, signal: AbortSignal,
  readPrices: ReturnType<typeof createQuoteReader>, site: Kit[] = [],
): Promise<FilteredSearch> {
  const now = currentHour();
  const priced = filter?.budget && apiConfig.backend !== "mock";
  const [catalog, common, local] = await Promise.all([
    combinedCandidates({ keyword: filter?.keyword ?? keyword, brand: "", grade: "", scale: "", trend: false, literal: !!filter || literal }, site),
    priced ? readPrices(now).catch(() => null) : [],
    priced && site.length ? listSiteDayQuotes(now).catch(() => null) : [],
  ]);
  if (signal.aborted) throw Error("搜索已取消");
  if ((!common && !site.length) || (!local && (!common || catalog.partial))) throw Error("今日报价不可用");
  const rows = catalog.facets.filter(row => siteKit(row.id) ? local : common);
  const snapshot = filterCatalog(rows, filter ?? { keyword }, [...(common ?? []), ...(local ?? [])], now);
  return {
    ...snapshot, kind: catalog.kind, hints: filter ? undefined : catalog.hints,
    partial: catalog.partial || !common || !local,
  };
}

export async function filteredPage<T extends Pick<FilteredSearch,"ids"|"partial"|"kind"|"hints">>(
  snapshot: T, page: number, site: Kit[] = [],
  read = (keys:string[]) => kitsByIds(keys, { titles: "page" }), replace = page === 1,
) {
  const ids = snapshot.ids.slice(replace ? 0 : (page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE);
  // 本站目录已包含可展示卡片，复用当前授权快照，翻页时仅补读共享行。
  const shared = ids.filter(id => !siteKit(id));
  const rows = shared.length ? await read(shared).catch(error => {
    // 首屏共享明细失败时仍可显示本站匹配。续页失败由上层保留已加载结果并重试。
    if (!replace || !site.length || !snapshot.ids.some(siteKit)) throw error;
    return null;
  }) : [];
  const available = rows ? snapshot : { ...snapshot, ids: snapshot.ids.filter(siteKit), partial: true };
  const shown = rows ? ids : available.ids.slice(0, page * KIT_PAGE_SIZE);
  const byId = new Map([...(rows ?? []).filter(k => !siteKit(k.id)), ...site.filter(k => siteKit(k.id))].map(row => [row.id, row]));
  const items = shown.flatMap(id => byId.get(id) ?? []);
  return { items, total: available.ids.length, kind: available.kind ?? "exact", hints: available.hints, snapshot: available };
}
