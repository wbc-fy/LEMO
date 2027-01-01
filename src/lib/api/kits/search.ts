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
  kitTitles, kitFilter, libraryCandidates, catalogCandidates, searchKits, readKitBatch, kitsByIds:sharedKits, brandCatalog,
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
      const { siteKitBatch } = await import("../cabinet/modTags");
      return (await siteKitBatch(keys.filter(siteLink), true)).map(row => ({...row,name:row.title}));
    } : undefined, options?.onPartial);
}

type Candidates = Awaited<ReturnType<typeof libraryCandidates>>;
type Query = KitQuery & { trend: boolean };

// 两个目录均在本站匹配。先比较匹配等级和相关性分数，同分或旧索引没有分数时按名次交错，
// 然后由上层对完整候选执行一次预算过滤、偏好排序和分页。
export function mergeCandidates(common: Candidates, local: Candidates): Candidates {
  const lines = new Map(common.lines);
  for (const [line, count] of local.lines) lines.set(line, (lines.get(line) ?? 0) + count);
  const rank = (page: Candidates) => !page.facets.length ? 0 :
    page.kind === "exact" ? 3 : page.kind === "similar" ? 2 : 1;
  const [first, second] = rank(common) >= rank(local) ? [common,local] : [local,common];
  const same = rank(first) === rank(second);
  const facets: Candidates["facets"] = [];
  for (let i=0; i<Math.max(first.facets.length, same ? second.facets.length : 0); i++) {
    if (first.facets[i]) facets.push(first.facets[i]);
    if (same && second.facets[i]) facets.push(second.facets[i]);
  }
  if (same && common.scores && local.scores) {
    const scores = {...common.scores, ...local.scores};
    facets.sort((a,b) => scores[b.id] - scores[a.id]);
  }
  const [lead, other] = same && facets[0] && siteKit(facets[0].id) ? [local,common] : [first,second];
  const hints = lead.hints && same && other.hints ? {
    correction: lead.hints.correction ?? other.hints.correction,
    filters: [...new Set([...lead.hints.filters,...other.hints.filters])],
    related: [...new Set([...lead.hints.related,...other.hints.related])].slice(0,4),
  } : lead.hints ?? (same ? other.hints : undefined);
  return { titles: common.titles, bank: common.bank, facets, lines: [...lines], kind:first.kind, hints };
}

export async function combinedCandidates(query: Query, site: Kit[], trends?: string[] | null,
  publicPage?: ReturnType<typeof libraryCandidates>): Promise<Candidates & {partial?:boolean}> {
  const visible = sharedAccount && typeof window !== "undefined" && pb().authStore.token
    ? site.filter(k => siteKit(k.id) && siteLink(k.id)) : [];
  const common = publicPage ?? libraryCandidates(query, trends?.filter(id => !siteKit(id)));
  if (!visible.length) return common;
  const local = catalogCandidates(visible, query, trends);
  const result = await common.catch(() => null);
  return result ? mergeCandidates(result,local) : {...local,partial:true};
}
