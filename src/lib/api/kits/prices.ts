import { createKitPrices } from "@lemo/model-library/prices";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb, toolOwner } from "@/lib/pocketbase";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { dayStart } from "@/lib/kitPrices";

export type { Dealer } from "@lemo/model-library/prices";
export const {
  listKitDealers, getKitMarket, listDayQuotes, listQuotesForKits, listKitQuotes, submitQuoteReview,
} = createKitPrices(
  () => sharedAccount ? toolPb() : pb(),
  id => sharedAccount ? toolOwner(id) : id,
  now => dayStart(now), ms => timeoutSignal(ms),
);
