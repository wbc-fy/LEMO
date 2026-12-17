import accounts from "./weiboAccounts.json" with { type: "json" };
import { domesticSource } from "./domesticSources.mjs";
import { catalogSource, sources } from "./catalogRegistry.mjs";

// Web 与离线索引使用同一来源规则。官微作者及 UID 由发布器在签发图库前核对。
export function approvedLiveSource(page, site, brand) {
  if (typeof page !== "string" || typeof brand !== "string" || !brand.trim())
    return false;
  const official = domesticSource(page);
  if (official) return official.site === site && official.brand === brand;
  if (/^https:\/\/www\.sina\.cn\/news\/detail\/\d{16}\.html$/.test(page))
    return Object.values(accounts).some(
      ([owner, author]) => owner === brand && site === "微博 · " + author,
    );
  const key = catalogSource(page);
  return Boolean(key && sources[key][2] === site);
}
