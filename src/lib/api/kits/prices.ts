import { createKitPrices } from "@lemo/model-library/prices";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb, toolOwner } from "@/lib/pocketbase";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { dayStart } from "@/lib/kitPrices";

export type { Dealer } from "@lemo/model-library/prices";
import { siteKit, siteLink } from "@lemo/cabinet/links";
import type { Quote } from "@/lib/kitPrices";

const common = createKitPrices(
  () => sharedAccount ? toolPb() : pb(),
  id => sharedAccount ? toolOwner(id) : id,
  now => dayStart(now), ms => timeoutSignal(ms),
);
const local = createKitPrices(() => {
  if (!sharedAccount || !pb().authStore.token) throw Error("请先登录");
  return pb();
}, id => id, now => dayStart(now), ms => timeoutSignal(ms), true);

function localId(id:string) {
  if (!siteKit(id) || !siteLink(id)) throw Error("型号编号无效");
  return id.slice(4);
}
const scoped = (rows:Quote[]) => rows.map(row => ({...row,kit:"kit:"+row.kit}));
export const { listDayQuotes } = common;
export const listSiteDayQuotes = async (now:number) => scoped(await local.listDayQuotes(now));
export const listKitDealers = async (id:string) => siteKit(id) ? local.listKitDealers(localId(id)) : common.listKitDealers(id);
export const getKitMarket = async (id:string) => siteKit(id) ? local.getKitMarket(localId(id)) : common.getKitMarket(id);
export async function listKitQuotes(id:string,today:number,range:"recent"|"archive") {
  return siteKit(id) ? scoped(await local.listKitQuotes(localId(id),today,range)) : common.listKitQuotes(id,today,range);
}
export async function listQuotesForKits(ids:string[],now:number) {
  const specific = ids.filter(siteKit).map(localId);
  const shared = ids.filter(id => !siteKit(id));
  const [rows, extra] = await Promise.all([
    shared.length ? Promise.resolve().then(() => common.listQuotesForKits(shared,now)).catch(() => null) : [],
    specific.length ? Promise.resolve().then(() => local.listQuotesForKits(specific,now)).catch(() => null) : [],
  ]);
  return { quotes: [...(rows ?? []), ...scoped(extra ?? [])], partial: !rows || !extra };
}
export const submitQuoteReview:typeof common.submitQuoteReview = async (owner,draft) => {
  if (siteKit(draft.kit)) {
    const kit = localId(draft.kit);
    if (!sharedAccount || !owner || pb().authStore.record?.id !== owner) throw Error("当前账号已切换");
    return local.submitQuoteReview(owner,{...draft,kit});
  }
  if (draft.kit.includes(":")) throw Error("型号编号无效");
  return common.submitQuoteReview(owner,draft);
};
