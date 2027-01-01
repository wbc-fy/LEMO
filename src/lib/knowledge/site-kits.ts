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
  return async (ids?:string[]) => {
    const base = publicBase("site");
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
    type Row = Record<string,string> & {id:string};
    async function request(query:string): Promise<{items:Row[]; more:boolean; revision?:string}> {
      const response = await fetch(base + "/api/lemo/site-kits?" + query, {
        headers: { Authorization: "Bearer " + token }, redirect:"error", cache:"no-store", signal:timeout,
      });
      if (!response.ok) throw Error("本站目录暂不可用");
      return response.json();
    }
    // 历史记录只恢复仍在目录内的已引用型号，不重建整个检索索引或拉取讨论。
    async function referenced(keys:string[]) {
      const items:Row[] = [];
      for (let i=0;i<keys.length;i+=20) {
        const batch = keys.slice(i,i+20);
        if (batch.some(id=>!/^[a-z0-9]{15}$/.test(id))) throw Error("型号编号无效");
        const data = await request("ids="+batch.join(","));
        items.push(...data.items.filter(row=>batch.includes(row.id)));
      }
      return {items,revision:""};
    }
    const {items,revision} = ids ? await referenced(ids) : await readSitePages<Row>(page=>request("catalog=1&page="+page));
    const local: Kit[] = [];
    for (const row of items) {
      if (!/^[a-z0-9]{15}$/.test(row.id) || !row.title?.trim() || !row.brand?.trim() || !sourceHost(row.sourceUrl)) continue;
      const id = "kit:" + row.id;
      const kit = indexKit({...row,id,name:row.title,updated:revision ?? ""});
      // 已核对资料来源，仅用于本地检索。禁止通过站内档案触发第三方详情抓取。
      local.push({...kit,sourceUrl:""});
    }
    if (ids || !local.length) return local;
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
