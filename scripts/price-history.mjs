// 独立追踪冻结的热门清单。仅写候选和断点，审核后方可进入 deals.json。
import {readFileSync,writeFileSync,renameSync,existsSync} from "node:fs";
import {join} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {accessCheck,download} from "./lib/kit-guides.mjs";
import {dayOf} from "./lib/price-tiers.mjs";
import {dealId,windowStart,matcher,inspectDeal,listings} from "./lib/price-history.mjs";

const root=process.argv[2],today=dayOf(Date.now()),start=windowStart(today);
function read(name,fallback){
  const file=join(root,name+".json");
  return existsSync(file)?JSON.parse(readFileSync(file,"utf8")):fallback;
}
function save(name,data){
  const file=join(root,name+".json");
  writeFileSync(file+".tmp",JSON.stringify(data),{mode:0o600});
  renameSync(file+".tmp",file);
}
const targets=new Set(read("history-targets",[]));
const kits=read("kits").filter(k=>targets.has(k.id));
if(!kits.length||kits.length!==targets.size) throw Error("热门清单缺失或存在未知型号");
const verified=read("deals",[]);
const match=matcher(kits,verified);
const known=new Set(verified.map(r=>dealId(r.url)));
const state=read("history-state",{pages:{},index:{},checks:{},pause:0});
const check=accessCheck();
const sources=[623,315735,637,316703,303878,296872,297122];
const checkpoint=()=>save("history-state",state);
async function get(url){
  await wait(3200);
  const why=await check(url);
  if(why) throw Error(why);
  return download(url,9500000);
}
function remember(rows){
  for(const r of rows){
    const id=dealId(r.url);
    if(id&&r.title&&r.amount&&!state.index[id]) state.index[id]=r;
  }
}
// 先用本机列表。每月重扫分页，日常只查首页。重复页、超过一年或空列表均停止翻页。
if(!state.seeded){
  for(const [brand,name] of [[623,"cnpromo"],[315735,"motors"]]){
    const rows=read(name,[]);
    remember(rows);
    const pages=new Set(rows.map(r=>r.n));
    const current=rows.some(r=>r.at&&dayOf(r.at)===today);
    if(current&&pages.size===Math.max(...pages)&&rows.some(r=>/^\d{4}-/.test(r.time)&&r.time<start))
      state.pages[brand]={deep:today,day:today,finished:true,page:pages.size+1,seen:[]};
  }
  state.seeded=true;
  checkpoint();
}
function active(brand){
  const p=state.pages[brand];
  return !p||(!p.finished&&p.page<=160)||p.day<today;
}
async function advance(brand){
  let p=state.pages[brand];
  if(!p||(p.finished&&p.day<today)){
    const deep=!p||p.deep.slice(0,7)!==today.slice(0,7);
    p=state.pages[brand]={day:today,deep:deep?today:p.deep,page:1,headOnly:!deep,seen:[]};
  }
  const base="https://pinpai.smzdm.com/"+brand+"/youhui/";
  let html;
  try {html=await get(base+(p.page===1?"":"p"+p.page+"/"));}
  catch(e){
    if(!/^HTTP (404|30[1278])$/.test(e.message)) throw e;
    p.finished=true;p.reason=e.message;return;
  }
  const rows=listings(html);
  if(!rows.length){
    if(!html.includes("什么值得买")||/滑动验证|安全验证|访问过于频繁/.test(html)) throw Error("促销列表异常");
    p.finished=true;p.reason="无公开记录";return;
  }
  const key=rows.map(r=>dealId(r.url)).join(",");
  const old=rows.every(r=>/^\d{4}-\d\d-\d\d/.test(r.time)&&r.time.slice(0,10)<start);
  remember(rows);
  p.finished=p.headOnly||old||p.seen.includes(key)||p.page>=160;
  p.seen.push(key);
  p.page++;
}

function pending(){
  const jobs=[];
  for(const [id,r] of Object.entries(state.index)){
    if(known.has(id)||state.checks[id]||(/^\d{4}-/.test(r.time)&&r.time.slice(0,10)<start)) continue;
    const kit=match(r.title);
    if(kit) jobs.push({...r,kit,id});
  }
  return jobs;
}
let scanned=0,checked=0;
if(Date.now()>=state.pause){
  try {
    for(const brand of sources.filter(active)){
      await advance(brand);scanned++;checkpoint();
    }
    for(const row of pending().slice(0,12)){
      let html;
      try {html=await get("https://m.smzdm.com/p/"+row.id+"/");}
      catch(e){
        if(!/^HTTP (404|30[1278])$/.test(e.message)) throw e;
        state.checks[row.id]={reason:e.message};checkpoint();continue;
      }
      const result=inspectDeal(row,html,Date.now());
      if(result.reason==="详情结构不明") throw Error(result.reason);
      state.checks[row.id]=result;
      checked++;checkpoint();
    }
    state.pause=0;
    delete state.error;
  } catch(e){
    state.pause=Date.now()+Math.max(21600000,e.retryMs||0);
    state.error=e.message;
    console.warn(e.message);
  }
}
checkpoint();
const fresh=Object.values(state.checks).filter(r=>!r.reason&&!known.has(r.id)&&targets.has(r.kit)&&dayOf(r.at)>=start);
const existing=verified.filter(r=>targets.has(r.kit)&&dayOf(r.at)>=start&&r.at<=Date.now());
const remaining=pending().length;
const coverage=kits.map(k=>{
  const dates=existing.filter(x=>x.kit===k.id).map(x=>dayOf(x.at)).sort();
  return {id:k.id,name:k.name,records:dates.length,days:new Set(dates).size,
    months:new Set(dates.map(x=>x.slice(0,7))).size,first:dates[0],last:dates.at(-1),
    candidates:fresh.filter(x=>x.kit===k.id).length};
});
save("history-coverage",{start,today,notice:"仅已核对促销，不等于成交价。缺日留空。",coverage});
const status={day:today,start,targets:kits.length,scanned,checked,remaining,
  notice:"仅追踪公开促销，候选未核实，缺报不补价。",
  indexed:Object.keys(state.index).length,verified:existing.length,verifiedKits:new Set(existing.map(r=>r.kit)).size,
  candidates:fresh.length,pause:state.pause,error:state.error,updated:Date.now(),
  more:Date.now()>=state.pause&&(remaining>0||sources.some(active))};
save("history-candidates",{notice:"历史促销候选，仅供复核，不代表成交价。会员、领券、地区、版本和税费以原页为准。",rows:fresh});
save("history-status",status);
console.log(status);
