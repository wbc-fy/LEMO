import "server-only";
import { readSitePages } from "@lemo/model-library/kitCatalog";
import { pairedSite } from "../config";
import { sourceHost } from "./kit-specs";
import { indexKit, publicBase, type Kit } from "./public-index";
import { bindReviews } from "./web-reviews";
import { commentReviews } from "./comment-reviews";
import { playerTerms, communityTerms } from "./player-terms";

// 单次问答或历史引用恢复专用。只向本站已验票的目录路由传递本站凭据，
// 不写入公共快照、图片库或型号报价索引。不把输入问题发往两个目录。
export function siteKnowledge(token: string, signal: AbortSignal) {
  if (!pairedSite || !token.startsWith("lweb_")) return undefined;
  return async () => {
    const base = publicBase("site");
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
    const {items,revision} = await readSitePages<Record<string,string> & {id:string}>(async page => {
      const response = await fetch(base + "/api/lemo/site-kits?catalog=1&page=" + page, {
        headers: { Authorization: "Bearer " + token }, redirect:"error", cache:"no-store", signal:timeout,
      });
      if (!response.ok) throw Error("本站目录暂不可用");
      return response.json();
    });
    const local: Kit[] = [];
    for (const row of items) {
      if (!/^[a-z0-9]{15}$/.test(row.id) || !row.title?.trim() || !row.brand?.trim() || !sourceHost(row.sourceUrl)) continue;
      const id = "kit:" + row.id;
      const kit = indexKit({...row,id,name:row.title,updated:revision ?? ""});
      // 已核对资料来源，仅用于本地检索。禁止通过站内档案触发第三方详情抓取。
      local.push({...kit,sourceUrl:""});
    }
    if (!local.length) return local;
    const [terms,comments] = await Promise.all([communityTerms(),commentReviews()]);
    const reviews = bindReviews(new Map(local.map(kit => [kit.id,kit])),comments);
    return local.map(kit => {
      const learnedTerms = terms.aliases.get(kit.id) ?? [];
      const aliases = playerTerms(kit.name, learnedTerms);
      const feedback = [terms.feedback.get(kit.id),reviews.get(kit.id)?.feedback].filter(Boolean).join("；");
      return {...kit,learnedTerms,feedback,playerTerms:aliases,search:[kit.search,...aliases,feedback].join("|")};
    });
  };
}
