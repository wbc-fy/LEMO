import { apiConfig } from "../../config";
import { brandOrigin } from "../../knowledge/origin";
import { currentHour, dailyLowest, dateLabel, dayStart, markets, type Quote } from "../../kitPrices";
import type { ModelFilter } from "../../searchIntent";
import { KIT_PAGE_SIZE, kitsByIds, libraryCandidates } from "./search";
import { listDayQuotes } from "./prices";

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

export async function prepareFilteredSearch(filter: ModelFilter, signal: AbortSignal, readPrices: ReturnType<typeof createQuoteReader>) {
  const now = currentHour();
  const [catalog, quotes] = await Promise.all([
    libraryCandidates({ keyword: filter.keyword, brand: "", grade: "", scale: "", trend: false, literal: true }),
    filter.budget && apiConfig.backend !== "mock" ? readPrices(now) : Promise.resolve([]),
  ]);
  if (signal.aborted) throw Error("搜索已取消");
  return filterCatalog(catalog.facets, filter, quotes, now);
}

export type FilteredSearch = ReturnType<typeof filterCatalog>;

export async function filteredPage(snapshot: FilteredSearch, page: number) {
  const ids = snapshot.ids.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE);
  const items = await kitsByIds(ids, { titles: "page" });
  return { items, total: snapshot.ids.length, kind: "exact" as const, hints: undefined };
}
