// Node 22.13+。单次采集或独立常驻，默认只写本机快照，不操作远端数据库。
import { mkdir, readFile, writeFile, rename, rmdir, stat, unlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { inScope } from "./lib/model-focus.mjs";
import { makerDigest } from "../src/lib/makerRelease.ts";
import { makers, catalogs as makerCatalogs } from "./lib/makers.mjs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { mockKits } from "../src/lib/mock/kits.ts";
import { candyCatalog, candyUrl, catalogs, catalogCards, officialProduct, bandaiCover } from "./lib/official-catalogs.mjs";
import { companies, catalogBrands, supplementSource, makerPages, modelBrands, snapshotSchema } from "../src/lib/modelSync.ts";
import { brands, download, companyLinks, hpoiProduct, motorCatalog, timeline, parsePost, duplicate, norm } from "./lib/model-sources.mjs";

const dir = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
const options = new Set(process.argv.slice(2));
const usePB = options.has("--pb");
const watch = options.has("--watch");
const file = usePB ? "pb.json" : "mock.json";
const curated = JSON.parse(await readFile(new URL("../src/lib/modelBriefs.json",import.meta.url),"utf8"));
// 同一商品的条码页与图片页可能不同。前七款的原始资料页不在 Hpoi。
const secondary = new Set(["99646","111641","114560","107373","99484","98642"].map(id=>"https://www.hpoi.net/hobby/"+id));

async function save(name,data) {
  const dst = resolve(dir,name);
  const tmp = dst+"."+process.pid+".tmp";
  await writeFile(tmp,JSON.stringify(data,null,2)+"\n",{mode:0o600});
  await rename(tmp,dst);
}

async function connect() {
  const url = new URL(process.env.LEMO_SYNC_PB_URL);
  if (url.protocol!=="https:" && !(url.protocol==="http:" && ["localhost","127.0.0.1"].includes(url.hostname)))
    throw Error("资料库连接只允许 HTTPS 或本机回环地址");
  if (!process.env.LEMO_SYNC_USER || !process.env.LEMO_SYNC_PASSWORD) throw Error("缺少采集账号");
  const {default:PocketBase}=await import("pocketbase");
  const pb = new PocketBase(url.origin);
  await pb.collection("users").authWithPassword(process.env.LEMO_SYNC_USER,process.env.LEMO_SYNC_PASSWORD);
  const flags = await pb.send("/api/lemo/self-flags",{method:"GET"});
  if (flags.isAdmin!==true) throw Error("需要有型号写入权限的管理员");
  return pb.collection("kits");
}

async function run(depth) {
  let state = {products:[],news:[]};
  try { state = snapshotSchema.parse(JSON.parse(await readFile(resolve(dir,file),"utf8"))); }
  catch (e) { if(e.code!=="ENOENT") throw Error("旧快照损坏，停止写入"); }
  const db = usePB ? await connect() : null;
  const known = db ? await db.getFullList({fields:"id,brand,name,productNo,sourceUrl,manualUrl,photo"}) : [...mockKits,...state.products.map(x=>x.kit)];
  const news = new Map(state.news.map(n=>[n.source,n]));
  const seen = new Set([...curated,...state.news].map(n=>n.source));
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const review=[], errors=[];
  const approvedIds=new Set(state.products.filter(p=>(!p.image&&supplementSource(p.kit.brand,p.kit.sourceUrl))||Object.hasOwn(makerPages,p.kit.brand)||catalogBrands.includes(p.kit.brand)).map(p=>p.kit.id));
  let current="摩动核";
  const initial=known.length;
  let added=0, stories=0, sources=0;
  async function attempt(url, fn) {
    try { await fn(); }
    catch (e) { errors.push({brand:current,url,reason:e.name==="ClientResponseError" ? "数据库写入失败" : e.message.slice(0,110)}); }
  }
  const cursors={...state.cursors};
  async function accept(row,approved=false,series="") {
    const {kit} = row;
    if(!approved&&!inScope({...kit,info:{series}}))return;
    const existing=duplicate(kit,known);
    if(existing) {
      if(approved && (existing.id!==kit.id || existing.brand!==kit.brand || existing.name!==kit.name || (existing.productNo||"")!==(kit.productNo||""))) throw Error("已收录记录与清单冲突 "+kit.id);
      if(existing.name!==kit.name && existing.id===kit.id || existing.name===kit.name && existing.sourceUrl!==kit.sourceUrl && !kit.productNo) review.push({brand:current,url:kit.sourceUrl,name:kit.name,reason:"名称或版本与已收录商品冲突"});
      return;
    }
    if (!approved && !row.image) {
      review.push({brand:current,url:kit.sourceUrl,name:kit.name,reason:"已核对资料，待补首图后收录"});
      return;
    }
    if (db) {
      // 永远只创建，不修改管理员维护的既有行，也不把外站图片导入正式图库。
      if (state.products.some(p=>p.kit.id===kit.id)) return;
      await db.create(kit);
    }
    known.push(kit);
    state.products.push(row);
    added++;
  }
  // 采集和发布分开。仅显式导入已锁定的清单，普通定时任务不会写入候选。
  if (options.has("--import-makers")) {
    const raw=await readFile(resolve(dir,"public-covers","makers-"+makerDigest+".json"),"utf8");
    if(createHash("sha256").update(raw).digest("hex")!==makerDigest) throw Error("厂商清单摘要不符");
    const records=Object.entries(JSON.parse(raw)).map(([id,r])=>({kit:{
      id,brand:r.brand,name:r.name,sourceUrl:r.page,aliases:r.aliases,scale:r.scale,
      productType:r.productType??"成品",grade:r.grade??"other",productNo:r.productNo||undefined
    }}));
    const validated=snapshotSchema.parse({updated:new Date().toISOString(),news:[],products:records});
    for(const row of validated.products){
      approvedIds.add(row.kit.id);
      current=row.kit.brand;
      await accept(row,true);
    }
    sources++;
  } else {
    if(watch && process.env.LEMO_CATALOG_SOURCES){
      const args=["--experimental-strip-types",fileURLToPath(new URL("./catalog.mjs",import.meta.url)),"--prepare=10"];
      try { await promisify(execFile)(process.execPath,args,{timeout:45*60*1000}); }
      catch { console.error("扩库异常，请检查目录报告"); process.exitCode=1; }
    }
    if(options.has("--makers") || watch){
      const args=["--experimental-strip-types",fileURLToPath(new URL("./makers.mjs",import.meta.url))];
      if(options.has("--backfill-makers") || watch) args.push("--backfill");
      try { await promisify(execFile)(process.execPath,args,{timeout:45*60*1000}); }
      catch { console.error("成品采集有异常，请检查厂商报告"); process.exitCode=1; }
    }

    for (const prefix of ["MNP","MNQ"]) {
      const url="https://www.mdhtoy.com/"+prefix+".html";
      await attempt(url, async()=>{
        const rows=motorCatalog(await download(url),prefix);
        sources++;
        for(const row of rows) await attempt(row.kit.sourceUrl,()=>accept(row));
      });
    }
    current="万代";
    await attempt(candyUrl,async()=>{
      const rows=candyCatalog(await download(candyUrl));
      sources++;
      for(const row of rows) await attempt(row.kit.sourceUrl,()=>accept(row));
    });
    for(const feed of catalogs){
      current=feed.brand;
      const history=cursors[feed.url] || 2;
      for(let i=0;i<=(feed.paged?depth:0);i++){
        // 历史页异常或到达末页时停止该目录，避免跨过失败页。
        const page=i===0 ? 1 : history+i-1;
        if(i>1 && cursors[feed.url]!==page) break;
        if(i) await sleep(900);
        const url=feed.url+(feed.paged?"?page="+page:"");
        const failures=errors.length;
        await attempt(url,async()=>{
          const html=await download(url);
          const cards=catalogCards(feed,html);
          sources++;
          for(const card of cards){
            const {sourceUrl,name}=card;
            if(!inScope({...card,brand:current,info:{series:feed.title}}))continue;
            if(known.some(k=>k.sourceUrl===sourceUrl || k.manualUrl===sourceUrl)) continue;
            await attempt(sourceUrl,async()=>{
              let row;
              let fetching=false;
              try {
                row=officialProduct(feed,card);
                if(!row){
                  await sleep(650);
                  fetching=true;
                  const detail=await download(sourceUrl);
                  fetching=false;
                  row=officialProduct(feed,card,detail);
                  await sleep(700);
                  fetching=true;
                  const results=await download("https://www.bandaispirits.co.jp/products/search/result.php?search=true&freeword="+encodeURIComponent(name));
                  fetching=false;
                  row=bandaiCover(row,results);
                }
              } catch(e) {
                if(fetching) throw e;
                review.push({brand:current,url:sourceUrl,name,reason:e.name==="ZodError"?"商品字段或图源待核":e.message});
                return;
              }
              await accept(row,false,feed.title);
            });
          }
          if(page>1 && failures===errors.length) cursors[feed.url]=page<9999 && html.includes("?page="+(page+1)+'"')?page+1:2;
        });
      }
    }
    for (const account of brands) {
      const {brand,uid}=account;
      current=brand;
      const profile="https://www.sina.cn/media/"+uid;
      await attempt(profile,async()=>{
        const entries=timeline(await download(profile));
        sources++;
        for(const entry of entries.filter(e=>!seen.has(e.source)).slice(0,12)) {
          const url="https://www.sina.cn/news/detail/"+entry.source+".html";
          await sleep(600);
          await attempt(url,async()=>{
            const html=await download(url);
            let post;
            try { post=parsePost(html,account,entry,today); }
            catch(e) { review.push({brand:current,url,reason:e.message.slice(0,80)}); return; }
            if (Date.parse(today)-Date.parse(post.date)>180*86400000) return;
            seen.add(post.source);
            if ([...news.values(),...curated].some(n=>n.brand===brand && n.title===post.title)) return;
            news.set(post.source,post);
            stories++;
          });
        }
      });
    }
    for(const [brand,company] of Object.entries(companies)){
      current=brand;
      const catalog="https://www.hpoi.net/company/"+company;
      await attempt(catalog,async()=>{
        const links=companyLinks(await download(catalog),brand);
        sources++;
        const selected=[...links].filter(([url,name])=>inScope({brand,name}) &&
          !secondary.has(url) && !known.some(k=>k.sourceUrl===url));
        for (const [url,name] of selected.slice(0,10)) {
          await sleep(600);
          await attempt(url,async()=>{
            const html=await download(url);
            let row;
            try { row=hpoiProduct(html,brand,url,name); }
            catch(e) { review.push({brand:current,url,name,reason:e.name==="ZodError"?"商品字段未通过校验":e.message}); return; }
            await accept(row);
          });
        }
      });
    }
  }
  const updated=new Date().toISOString();
  if (sources) {
    for (const post of news.values()) {
      const text = post.title + " " + post.summary;
      const matches = known.filter(k=>k.brand===post.brand && k.name.length>=4 && norm(text).includes(norm(k.name)));
      if(matches.length===1) post.kitId=matches[0].id;
    }
    const latest=[...news.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,200);
    await save(file,snapshotSchema.parse({updated,cursors,news:latest,products:state.products}));
  }
  const result={updated,sources,added,stories,models:known.filter(k=>k.sourceUrl).length,review:review.length,errors:errors.length};
  const manufacturers=[...new Set([...modelBrands,...catalogBrands])].map(brand=>{
    const rows=known.filter(k=>k.brand===brand && k.sourceUrl);
    return {brand,total:rows.length,added:known.slice(initial).filter(k=>k.brand===brand).length,
      missing:rows.filter(k=>!k.photo?.length).map(({id,name})=>({id,name})),
      review:review.filter(r=>r.brand===brand),errors:errors.filter(r=>r.brand===brand)};
  });
  for(const [key,m] of Object.entries(makers)){
    const row=manufacturers.find(r=>r.brand===m.brand);
    const stats=await readFile(resolve(dir,"makers",key+".json"),"utf8").then(JSON.parse)
      .catch(e=>{if(e.code!=="ENOENT") row.errors.push({url:makerCatalogs(key,1)[0],reason:"厂商报告损坏"});});
    row.missing=row.missing.filter(p=>!approvedIds.has(p.id));
    if(!stats) continue;
    const pending=stats.products.filter(p=>inScope({...p.kit,info:p.info})&&!duplicate(p.kit,known));
    row.review.push(...pending.map(p=>({name:p.kit.name,url:p.kit.sourceUrl,reason:p.photos.length+" 张高清图，待核验"})),
      ...stats.review.filter(r=>!r.name||inScope({brand:m.brand,name:r.name})).map(r=>({url:r.page,reason:r.reason})));
    row.errors.push(...(stats.errors||[]).map(r=>({url:r.page||r.url,reason:r.reason})));
  }
  const catalog=await readFile(resolve(dir,"makers","catalog.json"),"utf8").then(JSON.parse)
    .catch(e=>{if(e.code!=="ENOENT") throw e;});
  for(const row of manufacturers){
    row.missing=row.missing.filter(p=>!approvedIds.has(p.id));
    if(!catalog) continue;
    for(const p of catalog.products.filter(p=>p.kit.brand===row.brand&&inScope({...p.kit,info:p.info})&&!duplicate(p.kit,known)))
      row.review.push({name:p.kit.name,url:p.kit.sourceUrl,reason:p.photos.length+" 张高清图，待核验"});
    for(const r of catalog.review.filter(r=>r.brand===row.brand&&inScope(r))) row.review.push(r);
    for(const r of catalog.errors.filter(r=>r.brand===row.brand)) row.errors.push(r);
  }
  result.review=manufacturers.reduce((n,row)=>n+row.review.length,0);
  result.errors=manufacturers.reduce((n,row)=>n+row.errors.length,0);
  await save(file+".report.json",{...result,manufacturers,review,errors});
  console.log(result);
  if(!sources) throw Error("没有可用来源，已保留上次快照");
  return !result.errors;
}

let depth=options.has("--backfill") ? 7 : 1;
await mkdir(dir,{recursive:true});
do {
  const lock=resolve(dir,file+".lock");
  let locked=false;
  try {
    // 串行请求，单请求 15 秒超时。进程异常退出后的旧锁可在下一轮回收。
    const info = await stat(lock).catch(() => null);
    if (info && Date.now()-info.mtimeMs > 3600000) await rmdir(lock);
    await mkdir(lock);
    locked=true;
    await unlink(resolve(dir,file+".request")).catch(e=>{if(e.code!=="ENOENT") throw e});
    if((watch && !process.env.LEMO_PB_SERVER_URL) || (!watch && options.has("--reviews"))){
      try {
        await promisify(execFile)(process.execPath,["--experimental-strip-types",fileURLToPath(new URL("./player-reviews.mjs",import.meta.url))],{timeout:600000});
      } catch(e){console.warn("玩家评价部分不可用",e.stderr?.slice(-250));if(!watch)process.exitCode=1}
    }
    if(!watch && options.has("--details") && process.env.LEMO_PB_SERVER_URL){
      try{
        await promisify(execFile)(process.execPath,["--experimental-strip-types",fileURLToPath(new URL("./kit-detail.mjs",import.meta.url))],{timeout:600000});
      }catch{console.warn("公开规格补采中止，沿用有效记录");if(!watch)process.exitCode=1}
    }
    const ok=await run(depth);
    depth=1;
    if(!ok && !watch) process.exitCode=1;
  } catch(e) {
    console.error(e.code==="EEXIST"?"已有采集任务或残留锁":e.name==="ClientResponseError"?"数据库连接或鉴权失败":e.message);
    if(!watch) process.exitCode=1;
  } finally {
    if(locked && watch && process.env.LEMO_PB_SERVER_URL) {
      try {
        const result=await promisify(execFile)(process.execPath,[fileURLToPath(new URL("./knowledge-sync.mjs",import.meta.url))],{timeout:1500000});
        console.log(result.stdout.slice(-650));
      }catch(e){console.warn("逐款知识处理未全部完成，查看 knowledge-run.json",e.stderr?.slice(-280))}
    }
    if(locked) await rmdir(lock);
  }
  if(watch) {
    const next=Date.now()+6*3600000;
    do {
      await sleep(10000);
      if(await stat(resolve(dir,file+".request")).catch(()=>null)) break;
    } while(Date.now()<next);
  }
} while(watch);
