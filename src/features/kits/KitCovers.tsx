"use client";

import { businessApi } from "@/lib/edition/business";
import { batchReader, coverForKit, coverId } from "@/lib/coverBatch";
import { createContext, useContext, useEffect, useState } from "react";
import type { KitPreviews } from "@/lib/kitPreviews";
import type { Kit } from "@/lib/types";

const Covers = createContext<KitPreviews>({});
export function KitCoverProvider({ covers, children }: { covers: KitPreviews; children: React.ReactNode }) {
  return <Covers.Provider value={covers}>{children}</Covers.Provider>;
}

const readCover=batchReader(async ids=>{
  const response=await fetch(businessApi("/api/kit-previews?ids="+ids.join(",")));
  if(!response.ok)throw Error("封面暂不可用");
  return response.json();
}, 30_000);

// 只复用模型库公开图片，展柜不复制图片文件，也不保存临时签名。
export async function cabinetKitImage(kit: Kit) {
  const photo = kit.photos?.[0]?.urlLg || kit.imageUrl || kit.photos?.[0]?.url;
  if (photo || !coverId.test(kit.id)) return photo;
  return coverForKit(kit, await readCover(kit.id))?.image;
}

export function warmKitCovers(ids: string[]) {
  for (const id of ids) if (coverId.test(id)) void readCover(id);
}

export function useKitCover(kit?: Kit, fromList = false) {
  const covers = useContext(Covers);
  const id=kit && !kit.imageUrl && !kit.photos?.length ? kit.id : undefined;
  const initial=id && Object.hasOwn(covers,id) ? covers[id] : undefined;
  // 列表卡片仅在客户端取数后挂载。服务端渲染的入口仍以传入的首屏为准。
  const [loaded,setLoaded]=useState(() => {
    const row = fromList && id && !initial ? readCover.peek(id) : undefined;
    return row && id ? { id, row } : undefined;
  });
  useEffect(()=>{
    if(!id || initial || loaded?.id === id || !coverId.test(id))return;
    let active=true;
    void readCover(id).then(row=>{ if(active && row)setLoaded({id,row}); });
    return ()=>{active=false;};
  },[id,initial,loaded?.id]);
  if (!kit || !id) return;
  const cover = initial ?? (loaded?.id===id ? loaded.row : undefined);
  return coverForKit(kit, cover);
}
