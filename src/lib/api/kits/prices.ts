import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb, toolOwner } from "@/lib/pocketbase";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { dayStart, type markets, type Quote } from "@/lib/kitPrices";
import type { Observation } from "@/lib/kitMarketBars";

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

export function listKitDealers(kit: string) {
  return (sharedAccount ? toolPb() : pb()).send<{ hour: number; rows: Dealer[] }>("/api/lemo/kit-dealers", {
    method: "GET", query: { kit }, requestKey: null,
  });
}

export function getKitMarket(kit: string) {
  return (sharedAccount ? toolPb() : pb()).send<{ days: Observation[]; reference?: boolean }>("/api/lemo/kit-market", {
    method: "GET", query: { kit }, requestKey: null, signal: timeoutSignal(12000),
  });
}

export function listDayQuotes(now: number) {
  return (sharedAccount ? toolPb() : pb()).collection("kit_prices").getFullList<Quote>({
    filter: "hour >= " + dayStart(now), fields, sort: "id",
    batch: 1000, requestKey: null, signal: timeoutSignal(12000),
  });
}

export function listQuotesForKits(ids: string[], now: number) {
  if (!ids.length) return Promise.resolve<Quote[]>([]);
  const db = (sharedAccount ? toolPb() : pb());
  const filter = ids.map(id => db.filter("kit={:id}", { id })).join(" || ");
  return db.collection("kit_prices").getFullList<Quote>({
    filter: "hour >= " + dayStart(now) + " && (" + filter + ")", requestKey: null,
  });
}

// 近期和归档用同一个北京时间边界，恰好 90 天前的报价只归近期。
export function listKitQuotes(id: string, today: number, range: "recent" | "archive") {
  const db = (sharedAccount ? toolPb() : pb());
  const query = range === "recent" ? "kit={:id} && hour >= {:start}" : "kit={:id} && hour < {:start}";
  const filter = db.filter(query, { id, start: today - 90 * 24 });
  return db.collection("kit_prices").getFullList<Quote>({
    filter, fields, sort: "-hour", requestKey: null, signal: timeoutSignal(12000),
  });
}

type QuoteSubmission = {
  kit: string; platform: keyof typeof markets; title: string; shop: string;
  variant: string; sku: string; item: string; tmall: boolean; cents: number;
  kind: "stock" | "deposit" | "balance" | "total"; ship: string; captured: number;
};

export function submitQuoteReview(ownerId: string, draft: QuoteSubmission) {
  const record = { ...draft, captured: undefined, ownerId: sharedAccount ? toolOwner(ownerId) : ownerId, status: "pending" };
  return (sharedAccount ? toolPb() : pb()).collection("kit_quote_reviews").create(record, { requestKey: null });
}
