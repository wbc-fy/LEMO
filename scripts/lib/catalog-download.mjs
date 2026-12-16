import {setTimeout as sleep} from "node:timers/promises";
export function downloader(){
  const blocked=new Set(),next=new Map();
  return async function fetchBytes(url,image=false){
    const host=new URL(url).hostname;
    const at=Math.max(Date.now(),next.get(host)||0);
    if(blocked.has(host))throw Error("暂停 "+host);
    next.set(host,at+(image?350:1600));
    await sleep(at-Date.now());
    if(blocked.has(host))throw Error("暂停 "+host);
    const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(26000)});
    if([401,403,429].includes(r.status)) blocked.add(host);
    if(!r.ok||image&&!r.headers.get("content-type")?.startsWith("image/"))throw Error(host+" HTTP "+r.status);
    let size=0;
    const pieces=[];
    for await(const piece of r.body){
      size+=piece.length;
      if(size>16000000)throw Error("响应超限");
      pieces.push(piece);
    }
    return Buffer.concat(pieces);
  };
}
