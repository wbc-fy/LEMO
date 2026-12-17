// 批量发现与选图分开。候选索引仅写私有目录，不能直接进入正式库。
import {mkdir,readFile,writeFile,rename,rmdir,readdir} from "node:fs/promises";
import {resolve} from "node:path";
import {sources,brands} from "../src/lib/catalogRegistry.mjs";
import {indexCatalog,normalizeProduct} from "./lib/catalog-index.mjs";
import {prepare,rowId,shortlist} from "./lib/catalog-prepare.mjs";
import {downloader} from "./lib/catalog-download.mjs";
import {focusQueue,hotTopic,modelFocus} from "./lib/model-focus.mjs";

const args=process.argv.slice(2);
const opt=(name,def)=>args.find(s=>s.startsWith("--"+name+"="))?.split("=")[1]??def;
const limit=Number(opt("prepare",0)),depth=Number(opt("pages",1));
if(![limit,depth].every(n=>Number.isInteger(n)&&n>=0&&n<=250)) throw Error("批次上限为 250");
if(args.includes("--offline")&&limit) throw Error("离线模式禁止下载");
const root=resolve(process.env.LEMO_SYNC_DIR||".model-sync","makers");
const cache=resolve(root,"catalog");
const keys=[...new Set(opt("sources",process.env.LEMO_CATALOG_SOURCES||Object.keys(sources).join(",")).split(","))];
if(keys.some(k=>!Object.hasOwn(sources,k))) throw Error("未登记的来源");
const read=async(f,def)=>readFile(f,"utf8").then(JSON.parse).catch(e=>{if(e.code!=="ENOENT")throw e;return def});
async function save(path,data){
  const tmp=path+"."+process.pid+".tmp";
  await writeFile(tmp,JSON.stringify(data),{mode:0o600});
  await rename(tmp,path);
}
const fetchBytes=downloader();
const failures=[];
async function refresh(k){
  const cursor=resolve(cache,k+".cursor");
  const start=await read(cursor,2);
  const indexes=[1,...Array.from({length:depth},(_,i)=>start+i)];
  for(const page of indexes){
    const url="https://"+sources[k][0]+"/products.json?limit=250&page="+page;
    try{
      const {products}=JSON.parse((await fetchBytes(url)).toString("utf8"));
      if(!Array.isArray(products)||page===1&&!products.length) throw Error("目录不可用");
      const rows=products.map(normalizeProduct);
      await save(resolve(cache,k+page+".json"),rows);
      if(rows.length<250){await save(cursor,2);break}
      if(page>1)await save(cursor,page+1);
    }catch(e){
      failures.push({url,reason:e.message.slice(0,120)});
      break;
    }
  }
}

async function run(){
  if(!args.includes("--offline")) for(const k of keys) await refresh(k);
  const pages=[];
  for(const file of (await readdir(cache)).sort((a,b)=>a.localeCompare(b,"en",{numeric:true}))){
    const k=Object.keys(sources).find(key=>new RegExp("^"+key+"[0-9]+[.]json$").test(file));
    if(k) pages.push([k,await read(resolve(cache,file),[])]);
  }
  if(!pages.length) throw Error("无可用目录");
  const rows=indexCatalog(pages);
  await save(resolve(root,"index.json"),rows);
  const file=resolve(root,"catalog.json");
  const state=await read(file,{products:[],review:[]});
  const count=state.products.length;
  const done=new Set(state.products.map(r=>r.kit.id));
  const used=new Set(state.products.map(r=>r.kit.sourceUrl));
  if(!args.includes("--retry-review")) for(const r of state.review)done.add(r.id);
  // 独立采集器覆盖不到的发行版本也进入私有审核，发布仍受来源及逐款版本绑定约束。
  const filter=opt("brand","");
  if(filter&&!brands.includes(filter)) throw Error("未知厂商");
  const pending=rows.filter(r=>keys.includes(r.k)&&!used.has(r.page)&&(!filter||r.brand===filter)&&!done.has(rowId(r)));
  // 热门也不能跳过版本拆分、参数和多图检查。单列缺口，避免在初筛时丢失。
  const today=new Date().toISOString().slice(0,10);
  await save(resolve(root,"catalog-hot-review.json"),pending.flatMap(r=>{
    const priority=r.issue && hotTopic(r,today);
    return priority ? [{id:rowId(r),brand:r.brand,name:r.name,page:r.page,issue:r.issue,priority}] : [];
  }));
  const groups=shortlist(pending,new Set());
  const totals=new Map();
  for(const r of state.products) totals.set(r.kit.brand,(totals.get(r.kit.brand)||0)+1);
  groups.sort((a,b)=>(totals.get(a[0].brand)||0)-(totals.get(b[0].brand)||0));
  const queue=focusQueue(groups,today);
  await save(resolve(root,"catalog-queue.json"),queue.map(r=>({
    id:rowId(r),brand:r.brand,name:r.name,page:r.page,productType:r.productType,...modelFocus(r),priority:hotTopic(r,today)
  })));
  let attempts=0;
  // 每轮按厂商轮转，不让单个大厂耗尽下载预算。
  for(const r of queue){
    if(attempts>=limit)break;
    const id=rowId(r);
    if(done.has(id)) continue;
    attempts++;
    state.review=state.review.filter(v=>v.id!==id);
    try{
      const item=await prepare(r,fetchBytes,(name,buf)=>writeFile(resolve(root,"objects",name),buf));
      state.products.push(item);
    }catch(e){
      const issue={id,url:r.page,name:r.name,brand:r.brand,reason:e.message.slice(0,120)};
      if(/HTTP|暂停|timeout|fetch failed/i.test(issue.reason)) failures.push(issue);
      else state.review.push(issue);
    }
    done.add(id);
    await save(file,state);
  }
  state.updated=new Date().toISOString();
  state.errors=failures;
  await save(file,state);
  const summary={updated:state.updated,raw:pages.reduce((n,[,a])=>n+a.length,0),
    queued:queue.length,domestic:queue.filter(r=>modelFocus(r)?.domestic).length,
    candidates:rows.length,ready:rows.filter(r=>!r.issue).length,added:state.products.length-count,
    prepared:state.products.length,errors:failures.length,manufacturers:[]};
  for(const [brand,items] of Object.entries(Object.groupBy(rows,r=>r.brand))){
    summary.manufacturers.push({brand,candidates:items.length,ready:items.filter(r=>!r.issue).length});
  }
  await save(resolve(root,"catalog-report.json"),summary);
  console.log({...summary,manufacturers:summary.manufacturers.length});
  if(failures.length)process.exitCode=1;
}
await mkdir(cache,{recursive:true});
await mkdir(resolve(root,"objects"),{recursive:true});
const lock=resolve(root,"catalog.lock");
await mkdir(lock);
try{await run()}finally{await rmdir(lock)}
