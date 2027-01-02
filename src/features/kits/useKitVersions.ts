"use client";

import { useCallback, useEffect, useState } from "react";
import { siteKit } from "@lemo/cabinet/links";
import type { Kit } from "@/lib/types";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { combinedCandidates, kitsByIds } from "@/lib/api/kits/search";
import { siteVersions } from "./siteListing";
import { useCatalogState } from "./useSiteCatalog";

const empty = {variants:[] as Kit[],others:[] as Kit[]};
type Versions = typeof empty & {partial?:boolean};

async function versions(kit:Kit, local:Kit[], links:{id:string}[]):Promise<Versions> {
  if (siteKit(kit.id) && !local.some(row=>row.id===kit.id)) return empty;
  if (!kit.machineCode) return siteVersions(kit,local,links);
  // 机体号只交本站索引。先确定完整顺序，再由 kitsByIds 对公开编号分批、限并发读取。
  const pool = await combinedCandidates({keyword:"",brand:"",grade:"",scale:"",machineCode:kit.machineCode,trend:false,catalog:false},local);
  const ids = [...new Set(pool.facets.map(row=>row.id))].filter(id=>id!==kit.id);
  const keys = ids.filter(id=>!siteKit(id));
  const common = keys.length ? await kitsByIds(keys,{titles:"page"}).catch(()=>[]) : [];
  const visible = new Map([...local,...common].map(row=>[row.id,row]));
  const ordered = ids.flatMap(id=>visible.get(id) ?? []);
  const result = siteVersions(kit,ordered,links,local);
  return {...result,partial:pool.partial || result.variants.length !== ids.length};
}

export function useKitVersions(kit?: Kit, related?: {id:string}[]) {
  const [catalog] = useState(createSiteCatalogReader);
  const load = useCallback(async ():Promise<Versions> => {
    if (!kit) return empty;
    let partial = false;
    const local = await catalog().catch(error=>{
      if (siteKit(kit.id)) throw error;
      partial = true;
      return [];
    });
    const result = await versions(kit,local,related ?? []);
    return partial ? {...result,partial:true} : result;
  },[kit,related,catalog]);
  const paired = useCatalogState(sharedAccount && (kit?.machineCode || related?.length) ? load : null);
  const mixed = paired.status !== "disabled" && paired.status !== "unauthorized";
  const [attempt,setAttempt] = useState(0);
  const [page,setPage] = useState<{kit:Kit; result:Versions}>();
  useEffect(()=>{
    setPage(undefined);
    if (!kit?.machineCode || siteKit(kit.id) || mixed) return;
    let active = true;
    versions(kit,[],[]).then(result=>{
      if (active) setPage({kit,result});
    }).catch(()=>{
      if (active) setPage({kit,result:{...empty,partial:true}});
    });
    return ()=>{active=false;};
  },[kit,mixed,attempt]);
  if (mixed) return {...(paired.value ?? empty),
    retry:paired.failed || paired.value?.partial ? paired.retry : undefined};
  const current: Versions = page && page.kit===kit ? page.result : empty;
  return {...current,retry:current.partial ? ()=>setAttempt(n=>n+1) : undefined};
}
