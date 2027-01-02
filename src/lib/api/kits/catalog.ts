import { resolveTags, usable, type Decision } from "../../kitTags/model";
import { readSitePages } from "@lemo/model-library/kitCatalog";
import { pb, sessionUserId } from "../../pocketbase";
import { siteLink } from "@lemo/cabinet/links";
import { sharedAccount } from "../core/site-routing";
import type { Kit } from "../../types";
import { derivePhotoList } from "../core";

export type SiteKitSummary = { id: string; title: string };
export type SiteKitInfo = SiteKitSummary & Omit<Kit,"name"> & {photo?:string[];review?:Omit<Decision,"kit">};

export async function requestKits<T extends SiteKitSummary>(query: {id:string; detail?:1; tags?:1} | {ids:string;covers?:1} | {catalog:1;page:number;revision?:string;covers?:1;tags?:1}) {
  if (!sharedAccount || !sessionUserId()) throw Error("请先登录");
  const client = pb(), token = client.authStore.token;
  const result = await client.send<{items:T[];more:boolean;related?:SiteKitSummary[];revision?:string;unchanged?:boolean}>("/api/lemo/site-kits", {
    method:"GET", query, requestKey:null, cache:"no-store",
  });
  if (!token || client.authStore.token !== token) throw Error("账号已变化，请重新打开");
  const scoped = <K extends SiteKitSummary>(row: K) => {
    const id = "kit:" + row.id;
    if (!siteLink(id) || !row.title) throw Error("无效的本站型号");
    return { ...row, id };
  };
  return { revision:result.revision, unchanged:result.unchanged, items:result.items.map(scoped), more:result.more, related:(result.related ?? []).map(scoped) };
}

// 图片和型号保持同源，绝不能让共享库同号图片补位。
export function withSitePhotos(row: SiteKitInfo) {
  const photos = row.photo?.length ? derivePhotoList({
    collectionName:"kits", siteCatalog:true, id:row.id.slice(4), photo:row.photo,
  }) : [];
  return { ...row, photos, imageUrl: photos[0]?.url };
}

// 本站目录不写入共享索引或持久缓存，换号中断整次分页。
export function createSiteCatalogReader() {
  let previous: { token:string; revision:string; items:Kit[] } | undefined;
  return async ():Promise<Kit[]> => {
    const token = pb().authStore.token;
    if (previous?.token !== token) previous = undefined;
    const cached = previous;
    const {revision,items} = await readSitePages<Kit>(async page => {
      const response = await requestKits<SiteKitInfo>({
        catalog:1,tags:1, page, covers:1, ...(page === 1 && cached ? {revision:cached.revision} : {}),
      });
      if (!token || pb().authStore.token !== token) throw Error("账号已变化");
      return {...response, items:response.items.map(({review,...row}) => {
        const searchTags = review ? resolveTags(row.id,review.edition,[],{...review,kit:row.id})
          .tags.filter(usable).flatMap(tag=>[tag.label,...tag.aliases]) : [];
        return {...withSitePhotos(row), name:row.title, searchTags};
      })};
    },cached);
    previous = revision ? {token,revision,items} : undefined;
    return items;
  };
}

export async function siteKitBatch(keys:string[], covers = false) {
  const items:SiteKitInfo[] = [];
  const token = pb().authStore.token;
  for (let i=0;i<keys.length;i+=20) {
    const ids = keys.slice(i,i+20);
    if (!ids.every(key => siteLink(key) && key.startsWith("kit:"))) throw Error("本站型号编号无效");
    const result = await requestKits<SiteKitInfo>({ ids:ids.map(id=>id.slice(4)).join(","), ...(covers ? {covers:1} : {}) });
    if (pb().authStore.token !== token || result.items.some(row => !ids.includes(row.id))) throw Error("型号关联已变化");
    items.push(...result.items.map(withSitePhotos));
  }
  return items;
}

export async function siteKitDetail(key: string) {
  if (!siteLink(key) || !key.startsWith("kit:")) throw Error("无效的本站型号");
  const { items, related } = await requestKits<SiteKitInfo>({ id:key.slice(4), detail:1 });
  if (items.length !== 1 || items[0].id !== key) return null;
  const row = items[0];
  return { kit:{ ...withSitePhotos(row), name:row.title }, related };
}
