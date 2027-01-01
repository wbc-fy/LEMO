"use client";

import { useCallback, useEffect, useState } from "react";
import { siteKit } from "@lemo/cabinet/links";
import type { Kit } from "@/lib/types";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { combinedCandidates, kitsByIds, KIT_PAGE_SIZE, searchKits } from "@/lib/api/kits/search";
import { siteVersions } from "./siteListing";
import { useCatalogState } from "./useSiteCatalog";

const empty = {variants:[] as Kit[],others:[] as Kit[]};
const filter = (machineCode:string) => ({keyword:"",brand:"",grade:"",scale:"",machineCode,trend:false});

export function useKitVersions(kit?: Kit, related?: {id:string}[]) {
  const [catalog] = useState(createSiteCatalogReader);
  const id = kit?.id;
  const machineCode = kit?.machineCode;
  const load = useCallback(async ():Promise<typeof empty & {partial?:boolean}> => {
    if (!kit) return empty;
    let partial = false;
    const local = await catalog().catch(error=>{
      if (siteKit(kit.id)) throw error;
      partial = true;
      return [];
    });
    if (siteKit(kit.id) && !local.some(row=>row.id===kit.id)) return empty;
    const links = related ?? [];
    if (!machineCode) return siteVersions(kit,local,links);
    // 机体号只交给本站索引，工具端只按公开编号补齐当前页。保留来源前缀，避免同号覆盖。
    const pool = await combinedCandidates(filter(machineCode),local);
    const ids = pool.facets.map(row=>row.id).filter(key=>key!==kit.id && !siteKit(key)).slice(0,KIT_PAGE_SIZE);
    const common = ids.length ? await kitsByIds(ids,{titles:"page"}).catch(()=>null) : [];
    const visible = new Map([...local,...(common ?? [])].map(row=>[row.id,row]));
    const ordered = pool.facets.flatMap(row=>visible.get(row.id) ?? []);
    return {...siteVersions(kit,ordered,links,local), partial:partial || pool.partial || !common};
  },[kit,machineCode,related,catalog]);
  const paired = useCatalogState(sharedAccount && (machineCode || related?.length) ? load : null);
  const mixed = paired.status !== "disabled" && paired.status !== "unauthorized";
  const [attempt,setAttempt] = useState(0);
  const [page,setPage] = useState<{id:string; code:string; items:Kit[]; failed?:boolean}>();
  useEffect(()=>{
    setPage(undefined);
    if (!id || !machineCode || siteKit(id) || mixed) return;
    let active = true;
    searchKits(filter(machineCode),1).then(({items})=>{
      if (active) setPage({id,code:machineCode,items:items.filter(row=>row.id!==id)});
    }).catch(()=>{
      if (active) setPage({id,code:machineCode,items:[],failed:true});
    });
    return ()=>{active=false;};
  },[id,machineCode,mixed,attempt]);
  if (mixed) return {...(paired.value ?? empty),
    retry:paired.failed || paired.value?.partial ? paired.retry : undefined};
  const current = page && page.id===id && page.code===machineCode ? page : undefined;
  return {...empty,variants:current?.items ?? [],retry:current?.failed ? ()=>setAttempt(n=>n+1) : undefined};
}
