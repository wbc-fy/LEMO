import type { KitPreviews } from "./kitPreviews";
import type { Kit } from "./types";

export function coverForKit(kit: Kit, cover?: KitPreviews[string]) {
  const match = cover?.identity;
  if (match && (match.brand !== kit.brand || match.name !== kit.name || match.productNo !== (kit.productNo ?? ""))) return;
  return cover;
}

export const coverBatchSize = 30;
export const coverId = /^[a-zA-Z0-9_-]{1,64}$/;

export function coverSubset(index:KitPreviews, ids:string[]):KitPreviews {
  return Object.fromEntries(ids.filter(id=>Object.hasOwn(index,id)).map(id=>{
    const {image,site,page,identity}=index[id];
    return [id,{image,site,page,identity}];
  }));
}

// 同一轮渲染的卡片合并请求。只共享在途结果，重访时由浏览器控制短期缓存。
export function batchReader(read:(ids:string[])=>Promise<KitPreviews>) {
  type Value = KitPreviews[string] | undefined;
  const pending = new Map<string,Promise<Value>>();
  const queue = new Map<string,(value:Value)=>void>();
  function flush(){
    const ids = Array.from(queue.keys());
    while(ids.length){
      const batch = ids.splice(0,coverBatchSize);
      const callbacks = batch.map(id=>queue.get(id)!);
      void read(batch).catch(():KitPreviews=>({})).then(rows=>{
        batch.forEach((id,i)=>{
          pending.delete(id);
          callbacks[i](Object.hasOwn(rows,id)?rows[id]:undefined);
        });
      });
    }
    queue.clear();
  }
  return (id:string)=>{
    const existing = pending.get(id);
    if(existing)return existing;
    if(!queue.size)queueMicrotask(flush);
    const task = new Promise<Value>(resolve=>queue.set(id,resolve));
    pending.set(id,task);
    return task;
  };
}
