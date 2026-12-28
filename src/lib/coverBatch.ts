import type { KitPreviews } from "./kitPreviews";
import type { Kit } from "./types";

export function coverForKit(kit: Kit, cover?: KitPreviews[string]) {
  const match = cover?.identity;
  if (match && (match.brand !== kit.brand || match.name !== kit.name || match.productNo !== (kit.productNo ?? ""))) return;
  if (match?.version !== undefined && match.version !== (kit.version ?? "")) return;
  return cover;
}

export const coverBatchSize = 30;
export const coverId = /^[a-zA-Z0-9_-]{1,64}$/;

export function coverSubset(index:KitPreviews, ids:string[]):KitPreviews {
  return Object.fromEntries(ids.filter(id=>Object.hasOwn(index,id)).map(id=>{
    const {image,site,page,identity}=index[id];
    return [id,{image,site,page,identity,...(index[id].mark ? { mark:index[id].mark } : {})}];
  }));
}

// 预取只暂存请求成功的结果，供紧随其后的卡片复用。网络失败可立即重试。
export function batchReader(read:(ids:string[])=>Promise<KitPreviews>, ttl = 0) {
  type Value = KitPreviews[string] | undefined;
  const recent = new Map<string, { row: Value; until: number }>();
  const pending = new Map<string,Promise<Value>>();
  const queue = new Map<string,(value:Value)=>void>();
  function flush(){
    const ids = Array.from(queue.keys());
    while(ids.length){
      const batch = ids.splice(0,coverBatchSize);
      const callbacks = batch.map(id=>queue.get(id)!);
      void read(batch).catch(() => null).then(rows=>{
        batch.forEach((id,i)=>{
          pending.delete(id);
          const row = rows && Object.hasOwn(rows,id) ? rows[id] : undefined;
          if (ttl && rows) {
            if (recent.size >= 120) recent.delete(recent.keys().next().value!);
            recent.set(id, { row, until: Date.now() + ttl });
          }
          callbacks[i](row);
        });
      });
    }
    queue.clear();
  }
  const reader = (id:string)=>{
    const saved = recent.get(id);
    if (saved && saved.until > Date.now()) return Promise.resolve(saved.row);
    recent.delete(id);
    const existing = pending.get(id);
    if(existing)return existing;
    if(!queue.size)queueMicrotask(flush);
    const task = new Promise<Value>(resolve=>queue.set(id,resolve));
    pending.set(id,task);
    return task;
  };
  // 已经预热的卡片可在第一次绘制时拿到封面。未命中仍走原有的批量读取。
  reader.peek = (id: string) => {
    const saved = recent.get(id);
    return saved && saved.until > Date.now() ? saved.row : undefined;
  };
  return reader;
}
