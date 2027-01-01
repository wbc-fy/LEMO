import type PocketBase from "pocketbase";
import type { markets, Quote } from "./kitPrices";
import type { Observation } from "./kitMarketBars";

export type Dealer = {
  platform: keyof typeof markets;
  shop: string;
  guide: boolean;
  variant?: string;
  label: string;
  url: string;
  referenceCents: number;
  preorder: null | { total: number; deposit: number; balance: number; ship: string };
};

const fields = "kit,hour,jd,taobao,pinduoduo";

export function createKitPrices(
  client: () => PocketBase,
  owner: (id: string) => string,
  dayStart: (now: number) => number,
  timeoutSignal: (ms: number) => AbortSignal,
  localCatalog = false,
) {
  const options = localCatalog ? {query:{siteCatalog:"1"},cache:"no-store" as const} : {};
  function listKitDealers(kit: string) {
    return client().send<{ hour: number; rows: Dealer[] }>("/api/lemo/kit-dealers", {
      ...options, method: "GET", query: { ...options.query, kit }, requestKey: null,
    });
  }

  function getKitMarket(kit: string) {
    return client().send<{ days: Observation[]; reference?: boolean }>("/api/lemo/kit-market", {
      ...options, method: "GET", query: { ...options.query, kit }, requestKey: null, signal: timeoutSignal(12000),
    });
  }

  function listDayQuotes(now: number) {
    return client().collection("kit_prices").getFullList<Quote>({
      ...options,
      filter: "hour >= " + dayStart(now), fields, sort: "id",
      batch: 1000, requestKey: null, signal: timeoutSignal(12000),
    });
  }

  function listQuotesForKits(ids: string[], now: number) {
    if (!ids.length) return Promise.resolve<Quote[]>([]);
    const db = client();
    const filter = ids.map(id => db.filter("kit={:id}", { id })).join(" || ");
    return db.collection("kit_prices").getFullList<Quote>({
      ...options,
      filter: "hour >= " + dayStart(now) + " && (" + filter + ")", requestKey: null,
    });
  }

  // 近期和归档用同一个北京时间边界，恰好 90 天前的报价只归近期。
  function listKitQuotes(id: string, today: number, range: "recent" | "archive") {
    const db = client();
    const query = range === "recent" ? "kit={:id} && hour >= {:start}" : "kit={:id} && hour < {:start}";
    const filter = db.filter(query, { id, start: today - 90 * 24 });
    return db.collection("kit_prices").getFullList<Quote>({
      ...options,
      filter, fields, sort: "-hour", requestKey: null, signal: timeoutSignal(12000),
    });
  }

  type QuoteSubmission = {
    kit: string; platform: keyof typeof markets; title: string; shop: string;
    variant: string; sku: string; item: string; tmall: boolean; cents: number;
    kind: "stock" | "deposit" | "balance" | "total"; ship: string; captured: number;
  };

  function submitQuoteReview(ownerId: string, draft: QuoteSubmission) {
    const record = { ...draft, captured: undefined, ownerId: owner(ownerId), status: "pending" };
    return client().collection("kit_quote_reviews").create(record, { ...options, requestKey: null });
  }

  return {
    listKitDealers, getKitMarket, listDayQuotes, listQuotesForKits, listKitQuotes, submitQuoteReview,
  };
}
