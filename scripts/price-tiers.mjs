// 本机批处理。不同来源分别记账，任何结果都不写回线上行情。
import { readFileSync,writeFileSync,renameSync,existsSync,readdirSync,mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parse } from "node-html-parser";
import { dayOf,rank,quote,due,domesticQuery,sameTitle } from "./lib/price-tiers.mjs";
import { accessCheck,download,parseGuide } from "./lib/kit-guides.mjs";
import { sources } from "../src/lib/catalogRegistry.mjs";
import {acceptedCandidate,alternatePlan,catalogCny,compareQueries,retryMissing,retryPlan,searchCards,skuMap} from "./lib/guide-retry.mjs";
import { DatabaseSync } from "node:sqlite";

const [root,watch,mode="report"]=process.argv.slice(2);
const today=dayOf(Date.now());
const continuous=mode==="run"&&process.argv.includes("--continuous");
const before=Date.now();
let more=false;
let attempts=0;
const load=file=>JSON.parse(readFileSync(file,"utf8"));
const read=(name,defaultValue)=>existsSync(join(root,name))?load(join(root,name)):defaultValue;
function save(name,data) {
  const file=join(root,name);
  writeFileSync(file+".tmp",typeof data==="string"?data:JSON.stringify(data),{mode:0o600});
  try {renameSync(file+".tmp",file);}
  catch(e) {
    if(!name.endsWith(".csv")||!["EPERM","EBUSY","EACCES"].includes(e.code)) throw e;
    console.warn(name,"被占用，下批重试导出");
  }
}
// 每天只同步一次乐模公开字段。任一页失败就沿用此前完整快照。
async function refresh() {
  const manifest={
    kits:"id,name,grade,brand,productNo,jan,scale,productType,priceJpy,releaseDate,sourceUrl,aliases",
    owned_models:"kitId",posts:"kitId,views,likes",kit_prices:"kit,hour,jd,taobao,pinduoduo",
  };
  for(const [collection,fields] of Object.entries(manifest)) {
    const rows=[];
    for(let page=1;page<=200;page++) {
      const params=new URLSearchParams({page:String(page),perPage:"500",sort:"id",fields});
      const data=JSON.parse(await get("https://api.lemo67.com/api/collections/"+collection+"/records?"+params));
      rows.push(...data.items);
      if(page>=data.totalPages) {
        if(rows.length!==data.totalItems||!rows.length||
          (collection==="kits"&&new Set(rows.map(r=>r.id)).size!==rows.length)) throw Error("快照不完整");
        save(collection+".json",rows);
        break;
      }
      if(page===200) throw Error("快照超过分页上限");
    }
  }
}
if(!root||!watch||!["run","report","trial"].includes(mode)) throw Error("需要数据目录、固定清单目录及运行模式");
const check=accessCheck();
if(mode==="run"&&read("sync.json",{}).day!==today) {
  save("sync.json",{day:today});
  try {await refresh();} catch(e) {console.warn("保留上次公开快照",e.message);}
}
const kits=read("kits.json");
const byId=new Map(kits.map(k=>[k.id,k]));
const signals=new Map(kits.map(k=>[k.id,{posts:0,cabinets:0,platforms:0}]));
for(const {kitId} of read("owned_models.json",[])) if(signals.has(kitId)) signals.get(kitId).cabinets++;
for(const {kitId} of read("posts.json",[])) if(signals.has(kitId)) signals.get(kitId).posts++;
const channels=["jd","taobao","pinduoduo"];
const history=read("kit_prices.json",[]);
for(const r of history) {
  const s=signals.get(r.kit);
  if(s) s.platforms=Math.max(s.platforms,channels.filter(c=>r[c]>0).length);
}
const guides=readdirSync(watch).filter(f=>/^guides-\d{4}-\d\d-\d\d\.json$/.test(f))
  .sort().flatMap(f=>load(join(watch,f)).records).filter(r=>!r.reason&&r.cents>0&&byId.has(r.kit));
const pins=load(join(watch,"watch.json"));
for(const p of pins) if(signals.has(p.kit)) signals.get(p.kit).pinned=true;
for(const r of guides) {
  const s=signals.get(r.kit);
  s.pinned=true;
  const sales=pins.find(p=>p.kit===r.kit&&p.url===r.url)?.sales;
  s.sales=Math.max(s.sales||0,parseInt(sales,10)||0);
}
const state=read("state.json",{domestic:{},catalog:{},pause:{},cursor:{}});
const order=rank(kits,signals,today);

async function get(url) {
  await wait(continuous&&url.startsWith("https://tao.hooos.com/")?2000:3000);
  if(dayOf(Date.now())!==today) throw Error("跨日停止");
  const reason=await check(url);
  if(reason) throw Error(reason);
  return download(url,9500000);
}
function stop(host,e) {
  if(e.message==="跨日停止") return;
  state.pause[host]=Date.now()+Math.max(21600000,e.retryMs||0);
  console.warn(host,e.message);
  save("state.json",state);
}
// 发现页只用于选链接。详情的型号、店铺、币种和结构化金额须再次一致。
async function domestic(limit) {
  const host="tao.hooos.com", base="https://"+host;
  // 给固定导购任务预留时间，避免同一域名并发。
  function reserved(){
    const minutes=(Math.floor(Date.now()/60000)+480)%1440;
    return continuous&&minutes>=540&&minutes<625;
  }
  if(state.pause[host]>Date.now()||reserved()) return;
  if(continuous){
    try {await compareQueries({read,save,byId,get,reserved});}
    catch(e) {stop(host,e);return;}
  }
  for(const [id,entry] of Object.entries(state.domestic)){
    if(entry.pin&&byId.has(id)&&!sameTitle(byId.get(id),entry.pin.title)) delete entry.pin;
  }
  const file="domestic-"+today+".json", rows=read(file,[]);
  const last=r=>state.domestic[r.kit.id]?.day||"";
  // 日更在前，已到期的复查优先于首次发现，避免全库首轮挤掉每周复查。
  const priority=r=>r.tier==="日"?0:last(r)?1:2;
  const queue=order.filter(r=>!signals.get(r.kit.id).pinned&&domesticQuery(r.kit)&&due(last(r),r.tier,today))
    .sort((a,b)=>priority(a)-priority(b)||last(a).localeCompare(last(b)));
  for(const {kit} of queue.slice(0,limit)) {
    if(reserved()||dayOf(Date.now())!==today) break;
    const id=kit.id;
    let pin=state.domestic[id]?.pin;
    let url=pin?.url;
    let detail=false,cardCount,card;
    try {
      if(!pin) {
        const cards=await searchCards(get,domesticQuery(kit),Infinity);
        cardCount=cards.length;
        card=cards.find(c=>sameTitle(kit,c.title));
        if(card) url=base+card.path;
      }
      let result={reason:url?"详情标题不符":cardCount?"标题未通过":"搜索无商品"};
      if(url && /^https:\/\/tao\.hooos\.com\/goods_[\w-]+\.html$/.test(url)) {
        detail=true;
        const html=await get(url);
        const body=parse(html).querySelector("article [info]");
        const title=body?.querySelector("h1")?.text.trim()||"";
        const fields=body?.querySelectorAll("p i").map(el=>el.text.trim())||[];
        const field=label=>fields.find(t=>t.startsWith(label))?.slice(3).trim();
        if(!body && /安全验证|滑动验证|访问过于频繁|访问受限/.test(html)) throw Error("导购验证页");
        if((!card||title===card.title)&&sameTitle(kit,title)) {
          const candidate=pin||{url,title,shop:field("店铺："),mall:field("商城：")};
          result=parseGuide(null,html,candidate);
          if(!result.reason) pin=candidate;
        }
      }
      if(dayOf(Date.now())!==today) break;
      rows.push({kit:id,url,at:Date.now(),cards:cardCount,...result});
      save(file,rows);
      state.domestic[id]={day:today,pin:result.reason?undefined:pin,lowPrice:result.referenceCents<2500};
      save("state.json",state);
      attempts++;
      console.log(kit.name,result.reason||result.referenceCents);
    } catch(e) {
      // 搜索正常但商品已撤下时，只标记本条失效，保留型号、链接与日期。
      if(!detail||e.message!=="HTTP 404"||e.retryMs||dayOf(Date.now())!==today){
        stop(host,e);break;
      }
      rows.push({kit:id,url,at:Date.now(),reason:"商品详情 HTTP 404"});
      save(file,rows);
      state.domestic[id]={day:today};
      attempts++;
      save("state.json",state);
      console.log(kit.name,"商品详情 HTTP 404");
    }
  }
  if(attempts===limit&&queue.length>attempts) more=true;
  if(continuous&&!reserved()&&!(state.pause[host]>Date.now())){
    try {
      const args={read,save,get,reserved,order,state,today,skus};
      const limit=attempts?20:45;
      const extra=read("跨站补采清单.json",[]).length>0;
      const previous=read("retry-records.json",[]).length;
      const pending=await retryMissing({...args,limit:extra?Math.ceil(limit/2):limit});
      const used=extra?read("retry-records.json",[]).length-previous:0;
      const remaining=extra&&await retryMissing({...args,alternate:true,limit:limit-used});
      if(pending||remaining) more=true;
    } catch(e){stop(host,e);}
  }
}

// 登记来源按原链接精确归属。初采按站点游标推进，后续按到期型号单独读取。
const allowed=new Set(Object.values(sources).map(s=>s[0]));
const locale={"inshobby.com":"/en-as","japan-figure.com":"/en-sg"};
const sites=new Map();
for(const row of order) {
  const m=row.kit.sourceUrl?.match(/^https:\/\/([a-z0-9.-]+)\/products\/([-\w]+)$/);
  if(!m||!allowed.has(m[1])) continue;
  if(!sites.has(m[1])) sites.set(m[1],new Map());
  const items=sites.get(m[1]);
  items.set(m[2],items.has(m[2])?null:row);
}
const archive=[];
// 从原登记目录提取规格号，不把外币金额带入国内搜索或报价。
const catalogCodes=[];
function ingest(host,currency,rows) {
  for(const r of rows) {
    const handle=r.url.split("/").pop();
    if(!handle||sites.get(host)?.get(handle)?.kit.id!==r.kit) continue;
    if(host==="kotobukiya-us.com"&&Array.isArray(r.variants))catalogCodes.push(r);
    const q=quote(r,currency);
    if(!q) continue;
    const prev=state.catalog[r.kit];
    if(prev&&(prev.variant!==q.variant||prev.currency!==currency)) continue;
    const day=dayOf(r.at);
    if(!prev||prev.day<day) state.catalog[r.kit]={day,variant:q.variant,currency};
    archive.push({...q,day,kit:r.kit,url:r.url,at:r.at,title:r.title});
  }
}
mkdirSync(join(root,"catalog"),{recursive:true});
for(const day of readdirSync(join(root,"catalog")).sort()) {
  for(const file of readdirSync(join(root,"catalog",day)).filter(f=>f.endsWith(".json"))) {
    const {host,currency,rows}=read(join("catalog",day,file));
    ingest(host,currency,rows);
  }
}
const skus=skuMap(catalogCodes);
async function scan(host,items) {
  if(state.pause[host]>Date.now()) return;
  const base="https://"+host+(locale[host]||"");
  const list=[...items].filter(([,r])=>r);
  const last=r=>state.catalog[r.kit.id]?.attempt||state.catalog[r.kit.id]?.day;
  const queue=list.filter(([,r])=>last(r)&&due(last(r),r.tier,today))
    .sort(([,a],[,b])=>Number(b.tier==="日")-Number(a.tier==="日")||last(a).localeCompare(last(b)));
  const cursor=state.cursor[host]??={page:1};
  const seed=(!cursor.after||today>=cursor.after)&&list.some(([,r])=>!last(r));
  if(!queue.length&&!seed) return;
  const rows=[];
  const file=join("catalog",today,host+"-"+Date.now()+".json");
  let currency;
  function record(p,kit) {
    if(!Array.isArray(p.variants)) return;
    rows.push({kit,at:Date.now(),url:base+"/products/"+p.handle,title:p.title,product:p.id,
      variants:p.variants.map(({id,title,price,available,sku})=>({id,title,price,available,sku}))});
  }
  try {
    currency=(await get(base+"/")).match(/Shopify\.currency\s*=\s*\{\s*"active":\s*"([A-Z]{3})"/)?.[1];
    if(!currency) throw Error("币种不明");
    // 单品 Ajax 金额为百分之一货币单位。只接收之前已确认过的同币种、同规格。
    for(const [handle,r] of queue.slice(0,12)) {
      let p;
      try { p=JSON.parse(await get(base+"/products/"+handle+".js")); }
      catch(e) {
        if(e.message!=="HTTP 404") throw e;
        state.catalog[r.kit.id].attempt=today;
        continue;
      }
      state.catalog[r.kit.id].attempt=today;
      if(p.handle!==handle||!Array.isArray(p.variants)) continue;
      for(const v of p.variants) v.price=Number.isSafeInteger(v.price)?(v.price/100).toFixed(2):"";
      record(p,r.kit.id);
    }
    for(let i=0;seed&&i<5;i++) {
      const {products}=JSON.parse(await get(base+"/products.json?limit=100&page="+cursor.page));
      if(!Array.isArray(products)||products.length>100) throw Error("目录无效");
      for(const p of products) {
        const r=items.get(p.handle);
        if(r&&!last(r)) record(p,r.kit.id);
      }
      if(products.length<100||cursor.page>=250) {
        cursor.after=dayOf(Date.now()+30*86400000);
        cursor.page=1;
        break;
      }
      cursor.page++;
    }
  } catch(e) {stop(host,e);}
  if(rows.length) {
    save(file,{host,currency,rows});
    ingest(host,currency,rows);
  }
  save("state.json",state);
}
// 只访问模型库登记的资料页，不使用站内搜索或跳转到外部店铺。
async function profiles(){
  const host="www.hpoi.net";
  if(state.pause[host]>Date.now()) return;
  const rows=read("hp-audit.json",[]);
  const last=new Map(rows.map(r=>[r.kit,dayOf(r.at)]));
  const queue=order.filter(({kit,tier})=>/^https:\/\/www\.hpoi\.net\/hobby\/\d+$/.test(kit.sourceUrl)&&due(last.get(kit.id),tier,today));
  try {
    for(const {kit} of queue.slice(0,8)){
      const url=kit.sourceUrl;
      const doc=parse(await get(url));
      const page=doc.querySelector("title")?.text||"";
      if(!page.includes("Hpoi")||!page.includes("|")) throw Error("资料页异常");
      const desc=doc.querySelector('meta[name="description"]')?.attributes.content||"";
      const offer=doc.querySelectorAll(".hpoi-hpoiself .hpoiself-dropdown a.track-hobby-btn").map(a=>a.text.trim());
      if(dayOf(Date.now())!==today) return;
      rows.push({kit:kit.id,at:Date.now(),url,title:page.split("|")[0].trim(),list:desc.match(/定价: ([^,]+)/)?.[1],offer});
      save("hp-audit.json",rows);
    }
    if(queue.length>8) more=true;
  } catch(e){stop(host,e);}
}
if(mode==="run") {
  mkdirSync(join(root,"catalog",today),{recursive:true});
  const queue=Array.from(sites);
  async function catalogWorker(){
    while(queue.length){
      const [host,items]=queue.shift();
      await scan(host,items);
    }
  }
  // 每个站点只入队一次，单进程写状态。初采可与不同域名的目录并行。
  if(continuous) await Promise.all([domestic(65),profiles(),catalogWorker(),catalogWorker()]);
  else {await domestic(65);await catalogWorker();}
} else if(mode==="trial") {
  await domestic(25);
}
save("state.json",state);

const records=[];
function add(kit,at,kind,currency,amount,source,title="",variant="") {
  if(byId.has(kit)&&Number.isSafeInteger(at)&&Number(amount)>0)
    records.push({kit,day:dayOf(at),at,kind,currency,amount:String(amount),source,title,variant});
}
for(const r of history) for(const c of channels)
  add(r.kit,r.hour*3600000,"旧平台待核验","CNY",(r[c]/100).toFixed(2),c);
for(const r of guides)
  add(r.kit,r.observed,"固定导购","CNY",(r.cents/100).toFixed(2),r.url,r.title,r.shop);
for(const file of readdirSync(root).filter(f=>/^domestic-.*\.json$/.test(f)))
  for(const r of read(file)) if(!r.reason&&r.referenceCents>=2500&&byId.has(r.kit)&&sameTitle(byId.get(r.kit),r.title))
    add(r.kit,r.at,"新导购候选","CNY",(r.referenceCents/100).toFixed(2),r.url,r.title,r.shop);
const alternates=read("alternate-records.json",[]);
const alternateSet=new Set(alternates);
const supplemental=[...read("retry-records.json",[]),...alternates];

for(const r of supplemental){
  const kit=byId.get(r.kit);
  if(!kit||r.reason||!r.referenceCents||!r.title||!r.shop||
     !/^https:\/\/tao\.hooos\.com\/goods_[\w-]+\.html$/.test(r.url)||
     !acceptedCandidate(kit,alternateSet.has(r)?alternatePlan(kit,skus,r.query):retryPlan(kit,skus),r.title,r.referenceCents)) continue;
  add(r.kit,r.at,"补查导购候选","CNY",(r.referenceCents/100).toFixed(2),r.url,r.title,r.shop);
}
for(const r of read("hp-audit.json",[])){
  for(const [kind,amount] of catalogCny(byId.get(r.kit),r))
    add(r.kit,r.at,kind,"CNY",amount,r.url,r.title,"Hpoi");
}
for(const r of read("stock.json",[])) if(r.kind==="stock"&&r.currency==="CNY")
  add(r.kit,r.observed*1000,"店铺快照","CNY",r.price,r.url,r.title,r.sku);
// 仅导入人工对过版型、发布日期和金额的促销快照。保留实际发布时刻，不延展到有效期。
for(const r of read("deals.json",[])) {
  if(r.currency==="CNY"&&r.shop&&r.title&&/^https:\/\/m\.smzdm\.com\/p\/\d+\/$/.test(r.url)&&
     r.at===Date.parse(r.date)&&r.at<=Date.now()&&/^\d+(?:\.\d{1,2})?$/.test(r.amount))
    add(r.kit,r.at,"历史促销","CNY",r.amount,r.url,r.title,r.shop);
}
// 人工核对过的国内文章按原文发布日期保留，不进入现货池。
for(const r of read("国内历史参考售价.json",[])){
  if(r.currency==="CNY"&&r.title&&/^https:\/\/www\.chaihezi\.com\/node\/\d+$/.test(r.url)&&
     r.at===Date.parse(r.date)&&r.at<=Date.now()&&/^\d+(?:\.\d{1,2})?$/.test(r.amount))
    add(r.kit,r.at,"历史参考售价","CNY",r.amount,r.url,r.title,"拆盒 · 原文参考售价");
}
for(const r of archive) add(r.kit,r.at,r.state,r.currency,r.amount,r.url,r.title,r.variant);
const db=new DatabaseSync(join(root,"prices.sqlite3"));
db.exec("CREATE TABLE IF NOT EXISTS samples(kit TEXT, day TEXT, at INTEGER, kind TEXT, currency TEXT, amount TEXT, source TEXT, title TEXT, variant TEXT, PRIMARY KEY(kit,at,kind,source)); BEGIN");
db.exec("DELETE FROM samples WHERE kind IN ('新导购候选','补查导购候选')");
const insert=db.prepare("INSERT OR REPLACE INTO samples VALUES(?,?,?,?,?,?,?,?,?)");
for(const r of records) insert.run(r.kit,r.day,r.at,r.kind,r.currency,r.amount,r.source,r.title,r.variant);
db.exec("COMMIT");
const samples=db.prepare("SELECT * FROM samples ORDER BY at DESC").all().filter(r=>byId.has(r.kit)&&
  (r.kind!=="新导购候选"||sameTitle(byId.get(r.kit),r.title)));
db.close();
const groups=Map.groupBy(samples,r=>r.kit);
const count=rows=>new Set(rows.map(r=>r.kit)).size;
const legacy=samples.filter(r=>r.kind==="旧平台待核验");
const csv=rows=>"\ufeff"+rows.map(row=>row.map(v=>'"'+String(v??"").replace(/^\s*[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"').join(",")).join("\r\n")+"\r\n";
const disclaimer="公开参考，非成交价。优惠资格、库存、版本和税费请以商家结算页为准。";
const header=["优先级","频率","型号ID","品牌","名称","评分","依据","国内店铺","固定导购","新导购候选","别名导购候选","补查导购候选","资料页现货标价","资料定价","旧平台待核验","历史促销","历史参考售价","目录标价","预订全价","不可售标价","厂商日元建议价","最近国内检索","免责声明"];
const table=order.map(({position,tier,kit,score,reasons})=>{
  const rows=groups.get(kit.id)||[];
  function display(kind) {
    const r=rows.find(r=>r.kind===kind);
    if(!r) return "";
    const prices=rows.filter(x=>x.kind===kind&&x.day===r.day&&x.currency===r.currency).map(x=>Number(x.amount));
    const lo=Math.min(...prices),hi=Math.max(...prices);
    return r.day+" "+r.currency+" "+lo+(hi>lo?" 至 "+hi:"");
  }
  return [position,tier,kit.id,kit.brand,kit.name,score,reasons,
    ...["店铺快照","固定导购","新导购候选","别名导购候选","补查导购候选","资料页现货标价","资料定价","旧平台待核验","历史促销","历史参考售价","目录标价","预订全价","不可售标价"].map(display),
    kit.priceJpy,state.domestic[kit.id]?.day,disclaimer];
});
save("全库覆盖.csv",csv([header,...table]));
save("每日100款.csv",csv([header,...table.slice(0,100)]));
save("国内历史.csv",csv([["日期","型号ID","型号","类别","元","来源","店铺或规格","标题","免责声明"],
  ...samples.filter(r=>r.currency==="CNY").map(r=>[r.day,r.kit,byId.get(r.kit)?.name,r.kind,r.amount,r.source,r.variant,r.title,disclaimer])]));
const shops=["店铺快照","固定导购","新导购候选","别名导购候选","补查导购候选","资料页现货标价"];
const prior=new Set(samples.filter(r=>shops.includes(r.kind)&&r.kind!=="补查导购候选").map(r=>r.kit));
const retryIds=new Set(supplemental.map(r=>r.kit));
const retryRows=samples.filter(r=>r.kind==="补查导购候选");
save("补查命中.csv",csv([["日期","型号ID","品牌","名称","店铺","参考价（元）","原始标题","来源","是否已有其他店铺或导购","免责声明"],
  ...retryRows.map(r=>[r.day,r.kit,byId.get(r.kit).brand,byId.get(r.kit).name,r.variant,r.amount,r.title,r.source,prior.has(r.kit)?"是":"否",disclaimer])]));
const alternateTimes=new Set(alternates.map(r=>r.kit+"@"+r.at));
const report={免责声明:disclaimer,换词已查:count(alternates),
  换词复核通过:count(retryRows.filter(r=>alternateTimes.has(r.kit+"@"+r.at))),
  国内历史参考售价:count(samples.filter(r=>r.kind==="历史参考售价")),
  补查款数:retryIds.size,补查复核通过款数:count(retryRows),
  补查结果:Object.fromEntries(Array.from(Map.groupBy(supplemental,r=>r.reason||"详情通过"),([label,rows])=>[label,rows.length])),
  补查新增款数:count(samples.filter(r=>r.kind==="补查导购候选"&&!prior.has(r.kit))),
  国内参考不含资料定价及旧库:count(samples.filter(r=>shops.includes(r.kind)||["历史促销","百科起价","历史参考售价"].includes(r.kind))),
  国内参考含资料定价不含旧库:count(samples.filter(r=>r.currency==="CNY"&&r.kind!=="旧平台待核验")),日期:today,总数:kits.length,有记录:groups.size,国内含旧库:count(samples.filter(r=>r.currency==="CNY")),
  国内店铺与导购:count(samples.filter(r=>shops.includes(r.kind))),
  目录合计:count(archive),仅不可售:[...groups.values()].filter(rows=>rows.every(r=>r.kind==="不可售标价")).length,
  促销起止:[samples.findLast(r=>r.kind==="历史促销")?.day,samples.find(r=>r.kind==="历史促销")?.day],旧库起止:[legacy.at(-1)?.day,legacy[0]?.day],旧库日期数:new Set(legacy.map(r=>r.day)).size,
  多日旧库:[...Map.groupBy(legacy,r=>r.kit).values()].filter(rows=>new Set(rows.map(r=>r.day)).size>1).length,
  按类型款数:Object.fromEntries([...Map.groupBy(samples,r=>r.kind)].map(([k,v])=>[k,count(v)]))};
save("本轮报告.json",JSON.stringify(report,null,2));
console.log(report);
if(continuous){
  const remaining=order.filter(r=>!signals.get(r.kit.id).pinned&&!state.domestic[r.kit.id]);
  save("continuous.json",{day:today,started:before,ended:Date.now(),attempts,more,
    searched:kits.filter(k=>state.domestic[k.id]&&!signals.get(k.id).pinned).length,
    pinned:kits.filter(k=>signals.get(k.id).pinned).length,
    total:kits.length,remaining:remaining.length,pausedUntil:state.pause["tao.hooos.com"]||0});
}
