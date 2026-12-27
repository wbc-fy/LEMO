// 单次限量扫描。容器不持有数据库写权限、OSS 密钥或用户数据。
import {recoverCovers} from "./lib/cover-recovery.mjs";
import {inspectSeries,priorityFor} from "./lib/kit-coverage.mjs";
import {weiboCycle} from "./lib/weibo-cycle.mjs";
import {domesticCycle} from "./lib/domestic-cycle.mjs";
import {DatabaseSync} from "node:sqlite";
import {existsSync,readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {sources} from "../src/lib/catalogRegistry.mjs";
import {advance,catalogPage,catalogRow,lookupStores,pageSize,pendingRows,recover,redirects,reviewReason,stores} from "./lib/catalog-recovery.mjs";
import {downloader} from "./lib/catalog-download.mjs";
import {prepare,shortlist,sha} from "./lib/catalog-prepare.mjs";
import {focusQueue,hotTopic} from "./lib/model-focus.mjs";
import {compatible,detailCode,hold,identities,line,official} from "./lib/catalog-rules.mjs";

// 在小内存采集容器中只解码一张图，不缓存已处理的像素。
import sharp from "sharp";
sharp.cache(false);
sharp.concurrency(1);
// 仅在 SQLite 单条写入之间退出，未提交图库沿用原有候选重试机制。
setInterval(()=>{if(existsSync("/input/pause"))process.exit(75);},500).unref();
const batchLimit=[2,4,8].find(n=>String(n)===process.env.LEMO_BATCH_LIMIT)??8;
const db=new DatabaseSync("/state/queue.db");
db.exec("PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS cursor(k TEXT PRIMARY KEY,page INTEGER,next INTEGER,head INTEGER);"+
  "CREATE TABLE IF NOT EXISTS queue(page TEXT PRIMARY KEY,row TEXT,reason TEXT,next INTEGER,seen INTEGER);"+
  "CREATE TABLE IF NOT EXISTS evidence(page TEXT PRIMARY KEY,row TEXT,seen INTEGER);");
const now=Date.now(),hour=3600000,redirectStats={followed:0,rejected:0},get=downloader(redirectStats),summary={redirects:redirectStats,batchLimit,sources:{},checked:0,retail:{scanned:0,scope:0,existing:0,eligible:0}};
const records=JSON.parse(readFileSync("/input/kits.json")),kits=identities(records);
const hashes=new Set(readFileSync("/input/hashes","utf8").trim().split(/\s+/));
const light=batchLimit===2;
const alerts=existsSync("/input/demand.json")?JSON.parse(readFileSync("/input/demand.json","utf8")):[];
const requested=priorityFor(alerts,now);
summary.demand=alerts.length;
if (existsSync("/input/cover-tasks.json")) {
  try {
    const tasks = JSON.parse(readFileSync("/input/cover-tasks.json"));
    const results = await recoverCovers(tasks,get,hashes);
    writeFileSync("/output/cover-results.json",JSON.stringify(results));
    summary.coverChecks = results.length;
  } catch {
    summary.coverError = true;
  }
}
if(!light){
  const {gaps,...coverage}=await inspectSeries({db,get,now,records,alerts});
  summary.coverage=coverage;
  writeFileSync("/output/coverage.json",JSON.stringify({...coverage,now,gaps}));
}
const blocked=new Set();
const scanStores=light?[stores[Math.floor(now/hour)%stores.length]]:stores;
summary.mode=light?"light":"full";
const cursors=db.prepare("INSERT OR REPLACE INTO cursor VALUES (?,?,?,?)");
function failure(error,k) {
  if(/HTTP (401|403|429)/.test(error.message)){
    blocked.add(k);
    db.prepare("UPDATE cursor SET next=? WHERE k=?").run(now+6*hour,k);
    if(error.message.startsWith("cdn.shopify.com")) db.prepare("UPDATE cursor SET next=?").run(now+6*hour);
  }
  return error.message.slice(0,80);
}
const upsert=db.prepare("INSERT INTO queue VALUES(?,?,?,?,?) ON CONFLICT(page) DO UPDATE SET "+
  "row=excluded.row,seen=excluded.seen,reason=CASE WHEN row=excluded.row THEN reason ELSE excluded.reason END,"+
  "next=CASE WHEN row=excluded.row THEN next ELSE excluded.next END");
for(const k of lookupStores) {
  db.prepare("INSERT OR IGNORE INTO cursor VALUES(?,1,0,0)").run(k);
  const c=db.prepare("SELECT * FROM cursor WHERE k=?").get(k)??{page:1,next:0,head:0};
  if(c.next>now){blocked.add(k);summary.sources[k]="cooldown";continue;}
  if(!scanStores.includes(k))continue;
  const page=catalogPage(c,now,light);
  try {
    const url="https://"+sources[k][0]+"/products.json?limit="+pageSize+"&page="+page;
    const products=JSON.parse(await get(url)).products;
    if(!Array.isArray(products)||products.length>pageSize) throw Error("无效目录");
    db.exec("BEGIN");
    for(const p of products) {
      const r=catalogRow(k,p);
      summary.retail.scanned++;
      if(!r) continue;
      summary.retail.scope++;
      if(kits.has(r)){summary.retail.existing++;continue;}
      const reason=reviewReason(r);
      if(!reason)summary.retail.eligible++;
      upsert.run(r.page,JSON.stringify(r),reason,reason?Number.MAX_SAFE_INTEGER:0,now);
    }
    cursors.run(k,...advance(c,page,products.length,now));
    db.exec("COMMIT");
    summary.sources[k]=[page,products.length];
  } catch(error) {
    if(db.isTransaction)db.exec("ROLLBACK");
    cursors.run(k,c.page,now+hour,c.head);
    summary.sources[k]=failure(error,k);
  }
}
db.prepare("DELETE FROM evidence WHERE seen<?").run(now-30*24*hour);
db.prepare("DELETE FROM queue WHERE seen<?").run(now-90*24*hour);
const {stats,priority}=await recover({db,get,now,blocked,kits,failure,limit:light?2:5});
summary.recovery=stats;
const pending=[],remove=db.prepare("DELETE FROM queue WHERE page=?");
for(const entry of pendingRows(db,now,priority,light)) {
  const r=JSON.parse(entry.row);
  if(kits.has(r)) remove.run(r.page);
  else if(!blocked.has(r.k)) pending.push(r);
}
const batch=[];
summary.outcomes={};
function saveFor(r) {
  const dir="/output/"+sha(r.page);
  mkdirSync(dir,{recursive:true});
  return (name,data)=>writeFileSync(dir+"/"+name,data);
}
if(!light)await weiboCycle({db,get,now,hour,records,hashes,saveFor,summary,batch,kits});
if(!light)await domesticCycle({db,get,now,hour,records,hashes,saveFor,summary,batch,kits});
// 热门线索优先，其次是本轮多站同时出现的同名产品；每四次留一次给积压记录。
const signals=new Map();
const title=r=>r.brand+":"+r.name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
for(const r of pending) {
  const key=title(r);
  if(!signals.has(key))signals.set(key,new Set());
  signals.get(key).add(r.k);
}
const rank=r=>requested(r)?-2:priority.has(r.page)?-1:hotTopic(r)?0:signals.get(title(r)).size>1?1:2;
const queue=focusQueue(shortlist(pending,new Set())).sort((a,b)=>rank(a)-rank(b));
const oldest=pending.filter(r=>!priority.has(r.page)).reverse(),attempted=new Set();
while(queue.length) {
  const r=summary.checked%4===3&&oldest.length ? oldest.shift() : queue.shift();
  if(attempted.has(r.page))continue;
  attempted.add(r.page);
  if(summary.checked>=(light?4:24)||batch.length>=summary.batchLimit||Date.now()-now>(light?90000:380000))break;
  if(kits.has(r)||blocked.has(r.k))continue;
  const review=reviewReason(r);
  if(review) {
    db.prepare("UPDATE queue SET reason=?,next=? WHERE page=?").run(review,Number.MAX_SAFE_INTEGER,r.page);
    continue;
  }
  summary.checked++;
  let reason="",next=now+hour;
  try {
    r.code=detailCode(r,JSON.parse(await get(r.page+".js")));
    if(kits.has(r)) {
      // 不同单品页的包装条码相同，可能是再版或渠道误填，保留候选供人工核对。
      const review=kits.needsBarcodeReview(r);
      const outcome=review?"包装条码待核":"已收录";
      if(review)db.prepare("UPDATE queue SET reason=?,next=? WHERE page=?").run(outcome,Number.MAX_SAFE_INTEGER,r.page);
      else remove.run(r.page);
      summary.outcomes[outcome]=(summary.outcomes[outcome]??0)+1;
      continue;
    }
    const result=await prepare(r,get,saveFor(r));
    const images=result.photos.flatMap(p=>[p.sha,p.thumb]);
    if(new Set(images).size!==images.length||images.some(h=>hashes.has(h))) {
      reason="图片重复";next=now+30*24*hour;
    } else {
      const info={...r,images};
      const matches=db.prepare("SELECT row FROM evidence WHERE page<>? AND json_extract(row,'$.brand')=? AND "+
        "((?<>'' AND json_extract(row,'$.code')=?) OR EXISTS(SELECT 1 FROM json_each(json_extract(row,'$.images')) WHERE value IN (SELECT value FROM json_each(?))))")
        .all(r.page,r.brand,r.code,r.code,JSON.stringify(images)).map(x=>JSON.parse(x.row));
      const peer=matches.find(b=>!hold(b)&&compatible(info,b) && (
        (r.code && r.code===b.code) ||
        result.photos.filter(p=>b.images.includes(p.sha)||b.images.includes(p.thumb)).length>=2
      ));
      db.prepare("INSERT OR REPLACE INTO evidence VALUES(?,?,?)").run(r.page,JSON.stringify(info),now);
      if(!(official(r)&&r.code)&&!peer) {
        reason="等待第二来源";next=now+7*24*hour;
      } else {
        if(r.code)result.kit.jan=r.code;
        result.info.series=line(r);
        result.proof=peer?.page??"official";
        result.priority=hotTopic(r)?.topic;
        batch.push(result);
        kits.add(result.kit);
        for(const h of images)hashes.add(h);
        reason="等待发布";next=now+600000;
      }
    }
  }catch(error){
    reason=failure(error,r.k);
    if(redirects.some(end=>reason.endsWith(end))||/HTTP (404|410)$/.test(reason))next=now+24*hour;
  }
  const outcome=/HTTP [0-9]{3}$/.exec(reason)?.[0]??(
    ["等待第二来源","图片重复","等待发布","高清图不足或无法对应详情页","单品页不匹配","详情或版本变动"].includes(reason)?reason:"其他未核实");
  summary.outcomes[outcome]=(summary.outcomes[outcome]??0)+1;
  db.prepare("UPDATE queue SET reason=?,next=? WHERE page=?").run(reason,next,r.page);
}
summary.queue=db.prepare("SELECT reason,count(*) AS n FROM queue GROUP BY reason ORDER BY n DESC LIMIT 12").all();
summary.ready=batch.length;
console.log(JSON.stringify(summary));
writeFileSync("/output/batch.json",JSON.stringify(batch));
db.close();
