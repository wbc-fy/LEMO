import type { KitQuery } from "../../kitMatching";
import type { Kit } from "@/lib/types";
import { siteKit, siteLink } from "@lemo/cabinet/links";
import { createKitSearch, scopedKits } from "@lemo/model-library/search";
import { businessApi } from "@/lib/edition/business";
import { catalogUrl, unpackCatalog } from "../../kitCatalog";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { withKitTitle } from "../../kitTitles";
import { apiConfig } from "../../config";
import { kitHints, selectKits } from "../../kitDiscovery";
import { rankSearchKits } from "../../searchRank";
import { lineCounts, kitLines } from "../../kitLines";
import { pbGroups } from "../../searchTerms";
import { kitSearchText, kitGroups, kitMatcher, orderKits } from "../../kitMatching";
export { KIT_PAGE_SIZE, kitTerms, matchesKit, type KitQuery } from "../../kitMatching";
import { derivePhotoList, derivePhotoUrl, isIntentionalMock, q, remoteBoot, rk } from "../core";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb, toolPublic } from "../../pocketbase";
import { kitSchema, parseRows } from "../../schemas";
import { localCatalog } from "./localCatalog";

export const {
  kitTitles, kitFilter, libraryCandidates, scopedCandidates, catalogCandidates, searchKits, readKitBatch, kitsByIds:sharedKits, brandCatalog,
  filterBrandKits, brandResults, watchedKits,
} = createKitSearch({
  client: () => sharedAccount ? toolPb() : pb(),
  publicCatalogClient: sharedAccount ? () => toolPublic() : undefined,
  backend: () => apiConfig.backend,
  businessApi, catalogUrl, timeoutSignal, unpackCatalog, withKitTitle,
  kitHints, selectKits, rankSearchKits, kitSearchText, lineCounts, kitLines, pbGroups,
  kitGroups, kitMatcher, orderKits,
  derivePhotoList: row => derivePhotoList(row),
  derivePhotoUrl: (row, thumb) => derivePhotoUrl(row, thumb),
  isIntentionalMock: () => isIntentionalMock(),
  q: value => q(value), remoteBoot: () => remoteBoot(), rk: () => rk(),
  parseKits: rows => parseRows(kitSchema, rows), localCatalog,
});

// 按来源拆批后按原序还原。服务端无本人授权，只能展示普通目录。
export async function kitsByIds(ids:string[], options?:Parameters<typeof sharedKits>[1] & {onPartial?:()=>void}):Promise<Kit[]> {
  if (!ids.some(siteKit)) return sharedKits(ids,options);
  return scopedKits(ids, siteKit, keys => sharedKits(keys,options),
    sharedAccount && typeof window !== "undefined" ? async keys => {
      const { siteKitBatch } = await import("./catalog");
      return (await siteKitBatch(keys.filter(siteLink), true)).map(row => ({...row,name:row.title}));
    } : undefined, options?.onPartial);
}

type Candidates = Awaited<ReturnType<typeof libraryCandidates>>;
type Query = KitQuery & { trend: boolean };

export async function combinedCandidates(query: Query, site: Kit[], trends?: string[] | null,
  publicPage?: ReturnType<typeof libraryCandidates> | null): Promise<Candidates & {partial?:boolean}> {
  const token = sharedAccount && typeof window !== "undefined" ? pb().authStore.token : "";
  const visible = token ? site.filter(k => siteKit(k.id) && siteLink(k.id)) : [];
  if (publicPage === null && !visible.length) throw Error("共享热门趋势暂不可用");
  if (!visible.length) return publicPage ?? libraryCandidates(query, trends?.filter(id => !siteKit(id)));

  // 无筛选的首页复用匿名预载，完整列表交给同一个偏好排序器。热门名单缺失时只呈现可核实的部分。
  const initial = !Object.values(query).some(Boolean);
  let result: Candidates & {partial?:boolean};
  if (publicPage === null) {
    result = {...catalogCandidates(visible,query,trends),partial:true};
  } else if (initial || publicPage) {
    const page = await (publicPage ?? libraryCandidates(query)).catch(()=>null);
    result = page ? {...page, facets:[...page.facets,...visible]} : {...catalogCandidates(visible,query,trends),partial:true};
  } else {
    result = await scopedCandidates(query,visible,token,trends);
  }
  if (pb().authStore.token !== token) throw Error("账号已变化，请重新搜索");
  return result;
}

// 品牌基线与后续提醒都按同一授权范围读取。配对模式下共享目录匿名拉取，厂商条件只在本机匹配。
export async function watchedSiteRows(brands: string[], ids: string[], read?: () => Promise<Kit[]>) {
  if (!brands.length) return kitsByIds(ids);
  const load = read ?? (await import("./catalog")).createSiteCatalogReader();
  const rows = await load();
  return rows.filter(k => ids.includes(k.id) || (k.brand && brands.includes(k.brand)));
}

export async function followedIds(brand: string, signedIn: boolean) {
  const [common, local] = await Promise.all([
    watchedKits([brand], []),
    sharedAccount && signedIn ? watchedSiteRows([brand], []) : [],
  ]);
  return [...common, ...local].map(k => k.id);
}
