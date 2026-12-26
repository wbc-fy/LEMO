import {setTimeout as sleep} from "node:timers/promises";
import {catalogSource} from "../../src/lib/catalogRegistry.mjs";

// 仅允许登记站同款商品切换地区、语言或尾斜线，禁止变更商品和请求类型。
export function productRedirect(original,current,location){
  if(!location||!catalogSource(original.replace(/\.(js|json)$/,"")))return;
  const base=new URL(original);
  let dest;
  try{dest=new URL(location,current);}catch{return;}
  if(dest.origin!==base.origin||dest.username||dest.password||dest.hash)return;
  if(dest.pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/products\/)/i,"").replace(/\/$/,"")!==base.pathname)return;
  for(const [key,value] of dest.searchParams){
    if(!((key==="country"&&/^[A-Z]{2}$/.test(value))||(key==="currency"&&/^[A-Z]{3}$/.test(value))))return;
  }
  return dest.href;
}
export function downloader(stats={followed:0,rejected:0}){
  const blocked=new Set(),next=new Map();
  return async function fetchBytes(url,image=false,trace){
    const host=new URL(url).hostname;
    const visited=new Set();
    async function request(target){
      visited.add(target);
      const at=Math.max(Date.now(),next.get(host)||0);
      if(blocked.has(host))throw Error("暂停 "+host);
      next.set(host,at+(image?350:1600));
      await sleep(at-Date.now());
      if(blocked.has(host))throw Error("暂停 "+host);
      const r=await fetch(target,{redirect:"manual",signal:AbortSignal.timeout(26000)});
      if([401,403,429].includes(r.status)) blocked.add(host);
      if(!r.ok||image&&!r.headers.get("content-type")?.startsWith("image/")){
        await r.body?.cancel();
        if(!image&&[301,302,303,307,308].includes(r.status)){
          const dest=productRedirect(url,target,r.headers.get("location"));
          if(dest&&visited.size<3&&!visited.has(dest)){
            stats.followed++;
            return request(dest);
          }
          stats.rejected++;
        }
        throw Error(host+" HTTP "+r.status);
      }
      return r;
    }
    const r=await request(url);
    let size=0;
    if(trace)trace.finalUrl=r.url;
    const pieces=[];
    for await(const piece of r.body){
      size+=piece.length;
      if(size>16000000)throw Error("响应超限");
      pieces.push(piece);
    }
    return Buffer.concat(pieces);
  };
}
