// Node 22.13+。单次采集或独立常驻，默认只写本机快照，不操作远端数据库。
import { mkdir, readFile, writeFile, rename, rmdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { mockKits } from "../src/lib/mock/modparts.ts";
import { snapshotSchema } from "../src/lib/modelSync.ts";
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

async function run() {
  let state = {products:[],news:[]};
  try { state = snapshotSchema.parse(JSON.parse(await readFile(resolve(dir,file),"utf8"))); }
  catch (e) { if(e.code!=="ENOENT") throw Error("旧快照损坏，停止写入"); }
  const db = usePB ? await connect() : null;
  const known = db ? await db.getFullList({fields:"id,brand,name,productNo,sourceUrl"}) : [...mockKits,...state.products.map(x=>x.kit)];
  const news = new Map(state.news.map(n=>[n.source,n]));
  const seen = new Set([...curated,...state.news].map(n=>n.source));
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const review=[], errors=[];
  let added=0, stories=0, sources=0;
  async function attempt(url, fn) {
    try { await fn(); }
    catch (e) { errors.push({url,reason:e.name==="ClientResponseError" ? "数据库写入失败" : e.message.slice(0,110)}); }
  }
  async function accept(row) {
    const {kit} = row;
    const existing=duplicate(kit,known);
    if(existing) {
      if(existing.name!==kit.name && existing.id===kit.id) review.push({url:kit.sourceUrl,name:kit.name,reason:"已收录名称变化"});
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
  for (const prefix of ["MNP","MNQ"]) {
    const url="https://www.mdhtoy.com/"+prefix+".html";
    await attempt(url, async()=>{
      const rows=motorCatalog(await download(url),prefix);
      sources++;
      for(const row of rows) await attempt(row.kit.sourceUrl,()=>accept(row));
    });
  }
  for (const account of brands) {
    const {brand,uid,company}=account;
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
          catch(e) { review.push({url,reason:e.message.slice(0,80)}); return; }
          if (Date.parse(today)-Date.parse(post.date)>180*86400000) return;
          seen.add(post.source);
          if ([...news.values(),...curated].some(n=>n.brand===brand && n.title===post.title)) return;
          news.set(post.source,post);
          stories++;
        });
      }
    });
    const catalog="https://www.hpoi.net/company/"+company;
    await attempt(catalog,async()=>{
      const links=companyLinks(await download(catalog),brand);
      sources++;
      for (const [url,name] of [...links].slice(0,20)) {
        if(secondary.has(url) || known.some(k=>k.sourceUrl===url)) continue;
        await sleep(600);
        await attempt(url,async()=>{
          const html=await download(url);
          let row;
          try { row=hpoiProduct(html,brand,url,name); }
          catch(e) { review.push({url,name,reason:e.name==="ZodError"?"数据或首图未通过校验":e.message}); return; }
          await accept(row);
        });
      }
    });
  }
  const updated=new Date().toISOString();
  if (sources) {
    for (const post of news.values()) {
      const text = post.title + " " + post.summary;
      const matches = known.filter(k=>k.brand===post.brand && k.name.length>=4 && norm(text).includes(norm(k.name)));
      if(matches.length===1) post.kitId=matches[0].id;
    }
    const latest=[...news.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,200);
    await save(file,snapshotSchema.parse({updated,news:latest,products:state.products}));
  }
  const result={updated,sources,added,stories,models:known.filter(k=>k.sourceUrl).length,review:review.length,errors:errors.length};
  await save(file+".report.json",{...result,review,errors});
  console.log(result);
  if(!sources) throw Error("没有可用来源，已保留上次快照");
  return !errors.length;
}

await mkdir(dir,{recursive:true});
do {
  const lock=resolve(dir,file+".lock");
  let locked=false;
  try {
    // 最多 104 个串行请求，单请求 15 秒超时。进程异常退出后的旧锁可在下一轮回收。
    const info = await stat(lock).catch(() => null);
    if (info && Date.now()-info.mtimeMs > 3600000) await rmdir(lock);
    await mkdir(lock);
    locked=true;
    const ok=await run();
    if(!ok && !watch) process.exitCode=1;
  } catch(e) {
    console.error(e.code==="EEXIST"?"已有采集任务或残留锁":e.name==="ClientResponseError"?"数据库连接或鉴权失败":e.message);
    if(!watch) process.exitCode=1;
  } finally {
    if(locked) await rmdir(lock);
  }
  if(watch) await sleep(6*3600000);
} while(watch);
