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
  const start = replace ? 0 : (page - 1) * KIT_PAGE_SIZE;
  const limit = page * KIT_PAGE_SIZE - start;
  const byId = new Map(site.filter(k=>siteKit(k.id)).map(row=>[row.id,row]));
  const items: Kit[] = [];
  const missing = new Set<string>();
  // 少回记录时按完整批次向后补齐，避免连续下架导致逐条请求。只从快照移除已核实的缺项。
  for (let offset = start; offset < snapshot.ids.length && items.length < limit;) {
    const batch = snapshot.ids.slice(offset, offset + (offset === start ? limit : KIT_PAGE_SIZE));
    offset += batch.length;
    const shared = batch.filter(id=>!siteKit(id));
    if (shared.length) {
      try {
        for (const row of await read(shared)) if (!siteKit(row.id)) byId.set(row.id,row);
      } catch (error) {
        // 续页保留前几页等待重试。首屏可回退到当前授权目录，后续沿用同一份顺序。
        if (!replace || !snapshot.ids.some(id=>siteKit(id) && byId.has(id))) throw error;
        const local = {...snapshot,ids:snapshot.ids.filter(id=>siteKit(id) && byId.has(id)),partial:true};
        return {items:local.ids.slice(0,limit).map(id=>byId.get(id)!),total:local.ids.length,
          kind:local.kind ?? "exact",hints:local.hints,snapshot:local};
      }
    }
    for (const id of batch) {
      const item = byId.get(id);
      if (!item) missing.add(id);
      else if (items.length < limit) items.push(item);
    }
  }
  const current = missing.size
    ? {...snapshot, ids:snapshot.ids.filter(id=>!missing.has(id)), partial:true}
    : snapshot;
  return { items, total: current.ids.length, kind: current.kind ?? "exact", hints: current.hints, snapshot: current };
}
