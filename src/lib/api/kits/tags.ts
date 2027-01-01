import { createKitTags } from "@lemo/model-library/tags";
import { businessApi } from "@/lib/edition/business";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb } from "@/lib/pocketbase";
import type { KitTagSnapshot } from "@/lib/kitTags/model";

import { siteKit, siteLink } from "@lemo/cabinet/links";
import { readSiteSnapshots } from "@/lib/kitTags/catalog";
import { tagPage } from "@/lib/kitTags/page";

export type { Proposal, History } from "@lemo/model-library/tags";
export type Row = import("@lemo/model-library/tags").Row<KitTagSnapshot>;
export type Result = import("@lemo/model-library/tags").Result<KitTagSnapshot>;
const shared = createKitTags<KitTagSnapshot>(
  () => sharedAccount ? toolPb() : pb(),
  path => businessApi(path),
);

const local = createKitTags<KitTagSnapshot>(() => pb(), path => businessApi(path), true);

function localKey(id:string) {
  if (!sharedAccount || !siteKit(id) || !siteLink(id)) throw Error("型号来源无效");
  return id.slice(4);
}

export async function load(query:Record<string,string>):Promise<Result> {
  if (!sharedAccount && query.siteCatalog) throw Error("目录不可用");
  if (!query.siteCatalog && !siteKit(query.id || "")) return shared.load(query);
  if (query.id) localKey(query.id);
  const client = pb(), token = client.authStore.token;
  const rows = await readSiteSnapshots(query.id);
  if (client.authStore.token !== token) throw Error("登录已变化");
  const snapshots = new Map(rows.map(row=>[row.kitId,row]));
  const result = tagPage(new URLSearchParams(query),rows.map(row=>({kit:{...row,id:row.kitId}})),
    snapshots, kit=>kit.images);
  if (!query.id && result.items.length) {
    const { siteKitBatch } = await import("../cabinet/modTags");
    const kits = await siteKitBatch(result.items.map(row=>row.kitId),true);
    if (client.authStore.token !== token) throw Error("登录已变化");
    for (const row of result.items) {
      const kit = kits.find(k=>k.id === row.kitId);
      if (!kit) throw Error("资料已变化");
      row.images = kit.photos?.map(photo=>photo.url) ?? [];
    }
  }
  return result;
}

export function save(row:Row, action:string, data:Record<string,unknown>) {
  if (!siteKit(row.kitId)) return shared.save(row,action,data);
  return local.save({...row,kitId:localKey(row.kitId)},action,data);
}

export async function listProposals(page:number, catalog=false) {
  if (!catalog) return shared.listProposals(page);
  if (!sharedAccount) throw Error("目录不可用");
  const result = await local.listProposals(page);
  return {...result,items:result.items.map(item=>({...item,kit:"kit:"+item.kit}))};
}

export function listTagAudits(id:string,edition:string) {
  return siteKit(id) ? local.listTagAudits(localKey(id),edition) : shared.listTagAudits(id,edition);
}
