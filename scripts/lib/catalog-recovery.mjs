import {catalogSource,sources} from "../../src/lib/catalogRegistry.mjs";
import {candidate,productFields} from "./catalog-index.mjs";
import {compatible,detailCode,hold} from "./catalog-rules.mjs";
import {shortlist} from "./catalog-prepare.mjs";
import {modelFocus} from "./model-focus.mjs";

export const stores=["fig","kot","good","kit","usa","gs","jap"];
export const lookupStores=[...stores,"gund"];
export const pageSize=100;
const lastPage=Math.floor(25000/pageSize);
const hour=3600000;

export function catalogPage(cursor,now,light=false) {
  const page=cursor.page;
  // 轻采每小时只轮到一家，至少给每站一次续翻机会。
  const refresh=light?2*stores.length*hour:hour;
  return !cursor.head || now-cursor.head>=refresh || !Number.isInteger(page) || page<1 || page>lastPage ? 1 : page;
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
  if(!lookupStores.includes(k)||catalogSource(page)!==k)throw Error("来源未登记");
  const {product:p}=JSON.parse(await get(page+".json"));
  // 单品页描述可能把规格表放在长篇介绍之后。仍使用原有解析和冲突检查。
  const r=catalogRow(k,p,20000);
  if(!r||r.page!==page||!p.id||!r.vid)throw Error("单品不匹配");
  return {r,p};
}

// 搜索结果只提取 handle，不能充当独立证据，也不跟随返回的地址。
export async function findPeer(row,code,k,get,byTitle=false) {
  if(!lookupStores.includes(k)||k===row.k)return;
  const host="https://"+sources[k][0];
  const barcode=byTitle?"":code;
  const query=host+"/search/suggest.json?q="+encodeURIComponent(barcode||row.name)+
    "&resources[type]=product&resources[options][fields]="+(barcode?"variants.barcode":"title");
  const hits=JSON.parse(await get(query)).resources?.results?.products;
  if(!Array.isArray(hits)||hits.length!==1)return;
  const handle=hits[0].handle;
  if(typeof handle!=="string"||!/^[-\w]+$/.test(handle))return;
  const {r,p}=await product(k,host+"/products/"+handle,get);
  if(reviewReason(r)||!compatible({...row,code},{...r,code:detailCode(r,p)}))return;
  // 缺条码时完整同名只用于发现线索，后续仍须通过双图匹配或原厂带码验证。
  if(code ? detailCode(r,p)===code : r.name===row.name)return r;
}

function preferredStore(r,code){
  if(code&&r.brand==="万代"&&r.productType==="拼装")return "gund";
  if(r.brand==="寿屋")return "kot";
  if(["Good Smile","Max Factory","Good Smile Arts Shanghai"].includes(r.brand))return "good";
  return "usa";
}

export const redirects=[301,302,303,307,308].map(n=>" HTTP "+n);
// 给已到期的旧跳转保留深核机会，避免一个站把正常候选挤出窗口。
export function pendingRows(db,now,priority,light){
  const marks=redirects.map(()=>"?").join(",");
  const args=[now,...redirects];
  const normal=db.prepare(`SELECT rowid AS id FROM queue WHERE next<=? AND substr(reason,-9) NOT IN (${marks})
    ORDER BY page IN (SELECT value FROM json_each(?)) DESC,seen DESC,next,rowid DESC LIMIT ?`)
    .all(...args,JSON.stringify([...priority]),light?96:5000);
  const retry=db.prepare(`SELECT q.rowid AS id FROM queue q LEFT JOIN revisit v USING(page)
    WHERE q.next<=? AND substr(q.reason,-9) IN (${marks}) AND coalesce(v.at,0)<=?
    ORDER BY q.next,q.rowid LIMIT ?`).all(...args,now,light?1:3);
  // 排序只携带主键，避免商品详情和图片清单挤满临时文件。
  const read=db.prepare("SELECT row FROM queue WHERE rowid=?");
  return normal.concat(retry).map(({id})=>read.get(id));
}

const reasons=["等待第二来源","高清图不足或无法对应详情页","待补参数","高清图不足","待补规格","待核产品线","待核版本","版本待拆分","存在多种比例","配件或组合待核","需人工审核"];
export async function recover({db,get,now,blocked,kits,failure,limit}) {
  db.exec("CREATE TABLE IF NOT EXISTS revisit(page TEXT PRIMARY KEY,at INTEGER,turn INTEGER);"+
    "DELETE FROM revisit WHERE page NOT IN (SELECT page FROM queue)");
  // 保留一个第二来源名额，其余按各类上次服务时间轮换。
  const due=db.prepare(`WITH candidates AS (
    SELECT q.page,q.rowid AS id,q.next,v.at,coalesce(v.turn,0) AS turn,
      CASE WHEN substr(q.reason,-9) IN (${redirects.map(()=>"?")}) THEN '详情重定向' ELSE q.reason END AS reason
    FROM queue q LEFT JOIN revisit v USING(page)
  ), ranked AS (
    SELECT *,max(at) OVER (PARTITION BY reason) AS served FROM candidates
    WHERE reason IN (${reasons.map(()=>"?")},'详情重定向')
  ) SELECT page,reason,turn FROM ranked WHERE coalesce(at,0)<=? AND (reason!='详情重定向' OR next<=?)
    ORDER BY (reason='等待第二来源') DESC,coalesce(served,0),(reason='详情重定向') DESC,coalesce(at,0),id`);
  const read=db.prepare("SELECT row FROM queue WHERE page=?");
  const mark=db.prepare("INSERT OR REPLACE INTO revisit VALUES(?,?,?)");
  const stats={checked:0,refreshed:0,searches:0,matched:0,duplicates:0,redirects:0,errors:{}};
  const chosen=[],groups=new Set(),extra=[];
  // 不用 seen 作轮转时钟，重扫首页不应挤掉旧记录。
  for(const entry of due.iterate(...redirects,...reasons,now,now)){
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
  let spare=true;
  for(const {row,turn,reason:prior} of chosen){
    const k=row.k;
    if(blocked.has(k))continue;
    stats.checked++;
    if(prior==="详情重定向")stats.redirects++;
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
      const first=preferredStore(r,code);
      const peers=[...new Set([first,"kit","usa","gs",...stores])].filter(s=>s!==k);
      // 整轮最多多查一个备用站，仍须唯一命中并核对详情。
      let peer,attempt=0;
      const offset=turn%peers.length;
      for(const site of [...peers.slice(offset),...peers.slice(0,offset)]){
        if(blocked.has(site))continue;
        stats.searches++;
        try{
          // 备用站改用名称发现候选，有码商品仍须详情条码一致。
          peer=await findPeer(r,code,site,get,attempt++>0);
        }catch(error){
          failure(error,site);
          stats.errors[site]=/HTTP \d{3}/.exec(error.message)?.[0]??"未能核实";
        }
        if(peer||!spare)break;
        spare=false;
      }
      if(!peer)continue;
      if(kits.has({...peer,code})){
        // 同码且站内已有对应详情页，禁止以另一站标题重复发布。
        if(code&&kits.hasPage?.(peer.page)){
          db.prepare("UPDATE queue SET reason=?,next=? WHERE page=?").run("同码来源已入库",Number.MAX_SAFE_INTEGER,row.page);
          if(priority.delete(row.page))stats.refreshed--;
          stats.duplicates++;
        }
        continue;
      }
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
