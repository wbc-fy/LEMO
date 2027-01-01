import type { LookCard } from "@/lib/kitLooks";
import { readSiteSnapshots } from "@/lib/kitTags/catalog";
import { describeFeatures, rankLooks } from "@/lib/kitLookRanking";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb } from "@/lib/pocketbase";
import { siteKit, siteLink } from "@lemo/cabinet/links";

// 受限图片仅在完整站匹配，未提供图片时仍走原有的核验特征门槛。
export async function catalogLooks(id: string) {
  return (await catalogSuggestions(id)).items;
}

export async function catalogSuggestions(id:string):Promise<{items:LookCard[];partial?:boolean}> {
  if (!sharedAccount || !siteKit(id) || !siteLink(id)) return {items:[]};
  const client = pb();
  const token = client.authStore.token;
  if (!token) return {items:[]};
  const feature = (tags: Awaited<ReturnType<typeof readSiteSnapshots>>[number]) => describeFeatures({
    id: tags.kitId, key: tags.revision, tags, kind: tags.productType,
    name: tags.name, brand: tags.brand, files: [],
  });
  const [current] = await readSiteSnapshots(id);
  if (!current || client.authStore.token !== token) return {items:[]};
  if (current.images.length) {
    const response = await fetch("/api/kits/similar?id="+encodeURIComponent(id),{
      headers:{Authorization:"Bearer "+token},credentials:"omit",referrerPolicy:"no-referrer",
      cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("相似款暂不可用");
    const result:{id:string;items:LookCard[];partial?:boolean} = await response.json();
    if (result.id!==id || client.authStore.token !== token) throw Error("账号或型号已变化");
    const hits = result.items.filter(row=>siteKit(row.id) && siteLink(row.id)).slice(0,4);
    if (!hits.length) return {items:[], partial:result.partial};
    const { kitsByIds } = await import("@/lib/api/kits/search");
    const visible = new Map((await kitsByIds(hits.map(hit=>hit.id))).map(row=>[row.id,row]));
    if (client.authStore.token !== token) return {items:[]};
    const items = hits.flatMap(hit=>{
      const row = visible.get(hit.id);
      return row ? [{...hit,name:row.name,brand:row.brand || "",image:row.imageUrl}] : [];
    });
    return {items,partial:result.partial || items.length!==hits.length};
  }
  if (feature(current).signals.size < 2) return {items:[]};
  const pool = await readSiteSnapshots();
  const source = pool.find(row => row.kitId === id);
  if (!source || client.authStore.token !== token) return {items:[]};
  return {items:rankLooks(feature(source), pool.map(feature)).slice(0, 4)};
}
