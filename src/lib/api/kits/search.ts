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
import { pb, toolPb } from "../../pocketbase";
import { kitSchema, parseRows } from "../../schemas";
import { localCatalog } from "./localCatalog";

export const {
  kitTitles, kitFilter, libraryCandidates, catalogCandidates, searchKits, readKitBatch, kitsByIds:sharedKits, brandCatalog,
  filterBrandKits, brandResults, watchedKits,
} = createKitSearch({
  client: () => sharedAccount ? toolPb() : pb(),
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
export async function kitsByIds(ids:string[], options?:Parameters<typeof sharedKits>[1]):Promise<Kit[]> {
  if (!ids.some(siteKit)) return sharedKits(ids,options);
  return scopedKits(ids, siteKit, keys => sharedKits(keys,options),
    sharedAccount && typeof window !== "undefined" ? async keys => {
      const { siteKitBatch } = await import("../cabinet/modTags");
      return (await siteKitBatch(keys.filter(siteLink), true)).map(row => ({...row,name:row.title}));
    } : undefined);
}
