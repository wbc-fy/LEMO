"use client";

import { batchReader, coverId } from "@/lib/coverBatch";
import { createContext, useContext, useEffect, useState } from "react";
import type { KitPreviews } from "@/lib/kitPreviews";
import type { Kit } from "@/lib/types";

const Covers = createContext<KitPreviews>({});
export function KitCoverProvider({ covers, children }: { covers: KitPreviews; children: React.ReactNode }) {
  return <Covers.Provider value={covers}>{children}</Covers.Provider>;
}

const readCover=batchReader(async ids=>{
  const response=await fetch("/api/kit-previews?ids="+ids.join(","));
  if(!response.ok)throw Error("封面暂不可用");
  return response.json();
});

export function useKitCover(kit?: Kit) {
  const covers = useContext(Covers);
  const id=kit && !kit.imageUrl && !kit.photos?.length ? kit.id : undefined;
  const initial=id && Object.hasOwn(covers,id) ? covers[id] : undefined;
  const [loaded,setLoaded]=useState<{id:string;row:KitPreviews[string]}>();
  useEffect(()=>{
    if(!id || initial || !coverId.test(id))return;
    let active=true;
    void readCover(id).then(row=>{ if(active && row)setLoaded({id,row}); });
    return ()=>{active=false;};
  },[id,initial]);
  if (!kit || !id) return;
  const cover = initial ?? (loaded?.id===id ? loaded.row : undefined);
  const match = cover?.identity;
  if (match && (match.brand !== kit.brand || match.name !== kit.name || match.productNo !== (kit.productNo ?? ""))) return;
  return cover;
}
