import { readSitePages } from "@lemo/model-library/kitCatalog";
import { siteKit, siteLink } from "@lemo/cabinet/links";
import { resolveTags } from "./model";
import type { SiteKitInfo } from "@/lib/api/cabinet/modTags";

// 标签、相似推荐和审核均复用型号读取层。换号时中止整批，禁止跨站补位或写入共享索引。
export async function readSiteSnapshots(id?:string) {
  if (id !== undefined && (!siteKit(id) || !siteLink(id))) throw Error("型号不可用");
  const { requestKits, withSitePhotos } = await import("@/lib/api/cabinet/modTags");
  const { pb } = await import("@/lib/pocketbase");
  const client = pb(), token = client.authStore.token;
  const { items } = id
    ? await requestKits<SiteKitInfo>({id:id.slice(4),detail:1,tags:1})
    : await readSitePages<SiteKitInfo>(page=>requestKits<SiteKitInfo>({catalog:1,tags:1,page}));
  if (!token || client.authStore.token !== token) throw Error("账号已变化");
  return items.map(row => {
    const {id:kit,title,brand,productType,productNo,review} = row;
    if (!review || (id && kit !== id)) throw Error("型号或版本不匹配");
    return {...resolveTags(kit,review.edition,[],{kit,...review}),name:title,brand:brand || "",
      productType:productType || "",productNo,images:withSitePhotos(row).photos.map(photo=>photo.url)};
  });
}
