import { createKitSearch } from "@lemo/model-library/search";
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
  kitTitles, kitFilter, libraryCandidates, searchKits, readKitBatch, kitsByIds, brandCatalog,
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
