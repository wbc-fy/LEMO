import type { LookCard } from "@lemo/model-library/kitLooks";
import { catalogAccess } from "@/lib/edition/access";
import { pb } from "@/lib/pocketbase";
import { siteKit, siteLink } from "@lemo/cabinet/links";

// 两类型号同池匹配，受限结果再次按当前账号核对，绝不进入共享的浏览记忆。
export async function catalogSuggestions(id:string):Promise<{items:LookCard[];partial?:boolean}> {
  const valid = (key:string) => siteKit(key) ? siteLink(key) : /^[a-z0-9]{15}$/.test(key);
  if (!catalogAccess.siteCatalog || !valid(id)) return {items:[]};
  const client = pb();
  const token = client.authStore.token;
  if (!token) return {items:[]};
  const response = await fetch("/api/kits/similar?id="+encodeURIComponent(id),{
    headers:{Authorization:"Bearer "+token},credentials:"omit",referrerPolicy:"no-referrer",
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("相似款暂不可用");
  const result:{id:string;items:LookCard[];partial?:boolean} = await response.json();
  if (result.id!==id || client.authStore.token !== token) throw Error("账号或型号已变化");
  const hits = result.items.filter(row=>valid(row.id)).slice(0,4);
  const restricted = hits.map(hit=>hit.id).filter(siteKit);
  if (!restricted.length) return {items:hits,partial:result.partial};
  const { kitsByIds } = await import("@/lib/api/kits/search");
  if (client.authStore.token !== token) return {items:[]};
  const visible = new Map((await kitsByIds(restricted)).map(row=>[row.id,row]));
  if (client.authStore.token !== token) return {items:[]};
  const items = hits.flatMap<LookCard>(hit=>{
    if (!siteKit(hit.id)) return [hit];
    const row = visible.get(hit.id);
    return row ? [{...hit,name:row.name,brand:row.brand || "",image:row.imageUrl}] : [];
  });
  return {items,partial:result.partial || items.length!==hits.length};
}
