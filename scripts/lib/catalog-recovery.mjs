import {catalogSource,sources} from "../../src/lib/catalogRegistry.mjs";
import {candidate,productFields} from "./catalog-index.mjs";
import {compatible,detailCode,hold} from "./catalog-rules.mjs";
import {shortlist} from "./catalog-prepare.mjs";
import {modelFocus} from "./model-focus.mjs";

export const stores=["fig","kot","good","kit","usa","gs","jap"];
export const pageSize=100;
const lastPage=Math.floor(25000/pageSize);
const hour=3600000;

export function catalogPage(cursor,now) {
  const page=cursor.page;
  return now-cursor.head>=hour || !Number.isInteger(page) || page<1 || page>lastPage ? 1 : page;
}

export function advance(cursor,page,count,now) {
  const end=count<pageSize || page>=lastPage;
  // 回看首页保留深页进度，但不能把旧版遗留的 251 写回去。
  const resume=cursor.page>=2 && cursor.page<=lastPage ? cursor.page : 2;
  return [end?1:page===1?resume:page+1,end?now+hour:0,page===1?now:cursor.head];
}

export function catalogRow(k,p,bodyLimit=5200) {
  const r=candidate(k,productFields(p,bodyLimit));
  if(!r||!modelFocus(r))return;
  return {...r,title:p.title,pid:p.id,vid:p.variants[0]?.id,variants:p.variants.length};
}

export function reviewReason(r) {
  return hold(r)||(!shortlist([r],new Set()).length?"需人工审核":"");
}

async function product(k,page,get) {
  if(!stores.includes(k)||catalogSource(page)!==k)throw Error("来源未登记");
  const {product:p}=JSON.parse(await get(page+".json"));
  // 单品页描述可能把规格表放在长篇介绍之后。仍使用原有解析和冲突检查。
  const r=catalogRow(k,p,20000);
  if(!r||r.page!==page||!p.id||!r.vid)throw Error("单品不匹配");
  return {r,p};
}

// 搜索结果只提取 handle，不能充当独立证据，也不跟随返回的地址。
export async function findPeer(row,code,k,get) {
  if(!stores.includes(k)||k===row.k)return;
  const host="https://"+sources[k][0];
  const query=host+"/search/suggest.json?q="+encodeURIComponent(code||row.name)+
    "&resources[type]=product&resources[options][fields]="+(code?"variants.barcode":"title");
  const hits=JSON.parse(await get(query)).resources?.results?.products;
  if(!Array.isArray(hits)||hits.length!==1)return;
  const handle=hits[0].handle;
  if(typeof handle!=="string"||!/^[-\w]+$/.test(handle))return;
  const {r,p}=await product(k,host+"/products/"+handle,get);
  if(reviewReason(r)||!compatible({...row,code},r))return;
  // 缺条码时完整同名只用于发现线索，后续仍须通过双图匹配或原厂带码验证。
  if(code ? detailCode(r,p)===code : r.name===row.name)return r;
}

const reasons=["等待第二来源","待补参数","高清图不足","待补规格","待核产品线","待核版本","版本待拆分","存在多种比例","配件或组合待核","需人工审核"];
export async function recover({db,get,now,blocked,kits,failure,limit}) {
  db.exec("CREATE TABLE IF NOT EXISTS revisit(page TEXT PRIMARY KEY,at INTEGER,turn INTEGER);"+
    "DELETE FROM revisit WHERE page NOT IN (SELECT page FROM queue)");
  const due=db.prepare("SELECT q.page,q.reason,coalesce(v.turn,0) AS turn FROM queue q LEFT JOIN revisit v USING(page) "+
    "WHERE q.reason IN ("+reasons.map(()=>"?").join(",")+") AND coalesce(v.at,0)<=? "+
    "ORDER BY (q.reason='等待第二来源') DESC,coalesce(v.at,0),q.rowid");
  const read=db.prepare("SELECT row FROM queue WHERE page=?");
  const mark=db.prepare("INSERT OR REPLACE INTO revisit VALUES(?,?,?)");
  const stats={checked:0,refreshed:0,searches:0,matched:0,errors:{}};
  const chosen=[],groups=new Set(),extra=[];
  // 不用 seen 作轮转时钟，重扫首页不应挤掉旧记录。
  for(const entry of due.iterate(...reasons,now)){
    if(blocked.has(catalogSource(entry.page)))continue;
    if(groups.has(entry.reason)){
      if(extra.length<limit)extra.push(entry);
      continue;
    }
    const row=JSON.parse(read.get(entry.page).row);
    chosen.push({...entry,row});
    groups.add(entry.reason);
    if(chosen.length>=limit)break;
  }
  for(const entry of extra.slice(0,limit-chosen.length)){
    chosen.push({...entry,row:JSON.parse(read.get(entry.page).row)});
  }
  const priority=new Set();
  for(const {row,turn} of chosen){
    let k=row.k;
    if(blocked.has(k))continue;
    stats.checked++;
    mark.run(row.page,now+24*hour,turn+1);
    try {
      const {r,p}=await product(k,row.page,get);
      const code=detailCode(row,p);
      if(r.productType!==row.productType||r.brand!==row.brand||
        ["scale","size","material"].some(f=>row.info[f]&&row.info[f]!==r.info[f]))continue;
      if(kits.has({...r,code}))continue;
      const reason=reviewReason(r);
      // 刷新只能重新入队。版本、图片、规格、独立证据仍走原深核流程。
      if(!reason){
        db.prepare("UPDATE queue SET row=?,reason='',next=0,seen=? WHERE page=?")
          .run(JSON.stringify(r),now,r.page);
        priority.add(r.page);
        stats.refreshed++;
      }
      if(reason && !["待补参数","高清图不足","待补规格"].includes(reason))continue;
      const first=r.brand==="寿屋"?"kot":["Good Smile","Max Factory","Good Smile Arts Shanghai"].includes(r.brand)?"good":"usa";
      const peers=[...new Set([first,"kit","usa","gs",...stores])].filter(s=>s!==k);
      k=peers.slice(turn%peers.length).concat(peers).find(s=>!blocked.has(s));
      if(!k)continue;
      stats.searches++;
      const peer=await findPeer(r,code,k,get);
      if(!peer||kits.has({...peer,code}))continue;
      // 不向缺规格/图片的原记录移植资料，合格新线索必须自行取得独立证据。
      const existing=db.prepare("SELECT row,reason FROM queue WHERE page=?").get(peer.page);
      if(existing){
        if(existing.reason && existing.reason!=="等待第二来源")continue;
        const previous=JSON.parse(existing.row);
        if(previous.pid!==peer.pid||previous.vid!==peer.vid||previous.title!==peer.title||
          previous.vendor!==peer.vendor||previous.productType!==peer.productType||
          (previous.info.scale&&previous.info.scale!==peer.info.scale))continue;
      }
      db.prepare("INSERT OR REPLACE INTO queue VALUES(?,?,'',0,?)").run(peer.page,JSON.stringify(peer),now);
      priority.add(peer.page);
      stats.matched++;
    }catch(error){
      failure(error,k);
      stats.errors[k]=/HTTP \d{3}/.exec(error.message)?.[0]??"未能核实";
    }
  }
  return {stats,priority};
}
