import {inScope} from "./lib/model-focus.mjs";
import {mkdir,readFile,writeFile,rename,rmdir} from "node:fs/promises";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import sharp from "sharp";
import {makers,catalogs,discover,detail} from "./lib/makers.mjs";
import {product,duplicate} from "./lib/model-sources.mjs";

const root=resolve(process.env.LEMO_SYNC_DIR||".model-sync","makers");
const hash=b=>createHash("sha256").update(b).digest("hex");
const args=process.argv.slice(2);
const option=(name,fallback)=>args.find(a=>a.startsWith("--"+name+"="))?.split("=")[1]??fallback;
const keys=[...new Set(option("only",process.env.LEMO_MAKERS||Object.keys(makers).join(",")).split(","))];
const limit=Number(option("limit","10"));
if(!keys.every(k=>Object.hasOwn(makers,k))||!Number.isInteger(limit)||limit<1||limit>100) throw Error("无效厂商或批量上限");
async function save(name,data){
  const dest=resolve(root,name);
  await writeFile(dest+".tmp",JSON.stringify(data,null,2),{mode:0o600});
  await rename(dest+".tmp",dest);
}
const blocked=new Set(),last=new Map();
async function download(url,image=false){
  const host=new URL(url).hostname;
  if(blocked.has(host)) throw Error("来源已暂停 "+host);
  const at=Math.max(Date.now(),(last.get(host)||0)+900);
  last.set(host,at);
  await sleep(at-Date.now());
  if(blocked.has(host)) throw Error("来源已暂停 "+host);
  const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(25000)});
  if([401,403,429].includes(res.status)) blocked.add(host);
  if(!res.ok||image&&!res.headers.get("content-type")?.startsWith("image/")) throw Error(host+" HTTP "+res.status);
  const parts=[];
  let total=0;
  for await(const part of res.body){
    total+=part.length;
    if(total>(image?20:8)*1024*1024) throw Error("响应过大");
    parts.push(part);
  }
  const buf=Buffer.concat(parts);
  return image?buf:buf.toString("utf8");
}

async function gallery(id,urls){
  const photos=[];
  for(const url of urls.slice(0,9)){
    if(photos.length===5) break;
    const data=await download(url,true);
    const im=sharp(data,{limitInputPixels:40000000});
    const {width,height,format}=await im.metadata();
    if(!["jpeg","png","webp"].includes(format)||Math.max(width,height)<900||Math.min(width,height)<400||height/width>3) continue;
    const sha=hash(data);
    if(photos.some(p=>p.sha===sha)) continue;
    const thumb=await im.rotate().resize({width:400,withoutEnlargement:true}).webp({quality:78}).toBuffer();
    const base=id+"-"+hash(sha+hash(thumb)).slice(0,20);
    const file=base+"."+(format==="jpeg"?"jpg":format);
    await writeFile(resolve(root,"objects",file),data);
    await writeFile(resolve(root,"objects",base+"-thumb.webp"),thumb);
    photos.push({file,width,height,sha,thumb:hash(thumb),url});
  }
  if(photos.length<2) throw Error("不足两张高清图");
  return photos;
}

async function scan(key){
  const m=makers[key];
  const state=await readFile(resolve(root,key+".json"),"utf8").then(JSON.parse).catch(e=>{
    if(e.code!=="ENOENT") throw e;
    return {next:2,products:[],review:[]};
  });
  const retry=args.includes("--retry-review");
  const done=new Set([...state.products.map(r=>r.kit.sourceUrl),...(retry?[]:state.review.map(r=>r.page))]);
  // 无标题的目录只能查详情后分流。单独记录，避免反复消耗首页额度。
  const deferred=new Set(key==="ice"?[]:state.deferred||[]);
  if(process.env.LEMO_MODEL_SCOPE!=="all"&&!retry)for(const page of deferred)done.add(page);
  const errors=[], initial=state.products.length;
  let count=0;
  const pages=[1];
  if(args.includes("--backfill")&&key!=="ice") pages.push(state.next);
  for(const page of pages){
    if(count>=limit) break;
    const feeds=catalogs(key,page);
    let more=false;
    const batches=[];
    for(const url of feeds){
      try{
        const body=await download(url);
        const cards=discover(key,body);
        if(!cards.length&&page===1) throw Error("目录空白或结构变化");
        more ||= key==="ice"?false:key==="hot"?body.includes("index_"+(page+1)+".php"):JSON.parse(body).products.length===100;
        batches.push(cards);
      }catch(e){errors.push({url,reason:e.message})}
    }
    const queue=[];
    for(let i=0;i<Math.max(0,...batches.map(a=>a.length));i++) for(const list of batches) if(list[i]) queue.push(list[i]);
    for(const card of queue){
      if(done.has(card.page)) continue;
      if(card.title&&!inScope({brand:m.brand,name:card.title})){
        done.add(card.page);
        continue;
      }
      if(count>=limit) break;
      if(blocked.has(new URL(card.page).hostname)) break;
      count++;
      state.review=state.review.filter(r=>r.page!==card.page);
      try{
        const row=await detail(key,card,download);
        if(!inScope({...row.kit,info:row.info})){
          deferred.add(card.page);
          done.add(card.page);
          continue;
        }
        deferred.delete(card.page);
        const {kit}=product(row.kit);
        const match=duplicate(kit,state.products.map(x=>x.kit));
        if(match) throw Error("同名或同品番 "+match.id);
        const photos=await gallery(kit.id,row.urls);
        state.products.push({kit,site:row.site,info:row.info,photos,checkedAt:new Date().toISOString()});
        console.log(key,kit.id,photos.length,kit.name);
      }catch(e){
        const issue={page:card.page,name:card.title,reason:e.name==="ZodError"?"记录校验失败":e.message.slice(0,125)};
        if(/HTTP|fetch|timeout|来源已暂停|aborted/i.test(issue.reason)){errors.push(issue);continue}
        state.review.push(issue);
      }
      done.add(card.page);
      await save(key+".json",state);
    }
    if(page>1&&!errors.length&&queue.every(c=>done.has(c.page))) state.next=more?Math.min(999,page+1):2;
  }
  state.deferred=[...deferred];
  state.updated=new Date().toISOString();
  state.errors=errors;
  await save(key+".json",state);
  console.log(m.brand,{added:state.products.length-initial,total:state.products.length,review:state.review.length,errors:errors.length});
  return !errors.length;
}

await mkdir(resolve(root,"objects"),{recursive:true});
if(args.includes("--list")){
  for(const [key,m] of Object.entries(makers)){
    const state=await readFile(resolve(root,key+".json"),"utf8").then(JSON.parse).catch(e=>{if(e.code!=="ENOENT") throw e;});
    console.log(key,m.brand,keys.includes(key)?"启用":"暂停",m.site,{
      candidates:state?.products.length||0,review:state?.review.length||0,
      errors:state?.errors?.length||0,updated:state?.updated||null,next:state?.next||2
    });
  }
  process.exit(0);
}
const lock=resolve(root,"scan.lock");
do {
  await mkdir(lock);
  try{
    blocked.clear();
    const results=await Promise.allSettled(keys.map(scan));
    for(const r of results) if(r.status==="rejected") console.error(r.reason.message);
    if(!args.includes("--watch")&&results.some(r=>r.status==="rejected"||!r.value)) process.exitCode=1;
  }finally{await rmdir(lock)}
  if(args.includes("--watch")) await sleep(6*3600000);
}while(args.includes("--watch"));
