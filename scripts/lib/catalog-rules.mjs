import {normalize} from "../../src/lib/catalogRegistry.mjs";
import {kitLines} from "../../src/lib/kitLines.ts";
import {modelFocus} from "./model-focus.mjs";
import {rowId} from "./catalog-prepare.mjs";

// UPC-A 和 EAN-13 使用相同的校验算法。SKU 不是条码。
export function gtin(value) {
  const s=String(value??"").trim().padStart(13,"0");
  if(!/^\d{12,13}$/.test(String(value??"").trim()) || /^(\d)\1+$/.test(s)) return "";
  return [...s].reduce((n,d,i)=>n+Number(d)*(i%2?3:1),0)%10===0?s:"";
}

export function line(row) {
  return kitLines({...row,sourceUrl:row.page,grade:"other"}).find(v=>v!=="其他系列");
}

export function hold(row) {
  if(row.issue) return row.issue;
  // 有独立条码和完整多图的配件仍不属于整机。含混的本体加改件组合先留待核。
  if(/\b(?:M\.?\s*S\.?\s*G\.?\s+\d+|modeling support goods|hands?|hair|faces?|heads?|eyes?|legs?|feet|joints?|arms? unit|torso|emblem|base set|stand set|customi[sz]e|option|optional|expansion|attachment|booster pack|support unit|dress up|costume|equipment set|conversion|armament|backpack|water ?slides?|sticker|decals?|add[ -]?on|loadout|extension kit|skin colou?r|weapons?)\b|ハンドパーツ|手首|替换手|手型|表情包|配件|扩展包|武器包/i.test(row.name.normalize("NFKC"))) return "配件或组合待核";
  if(!modelFocus(row)||!line(row)) return "待核产品线";
  if(row.name.length>100 || row.name.length<4 || row.variants!==1 ||
     /re[\s-]?issue|restock|re[\s-]?release|damaged|used|pre.?owned|deposit|pre.?order|bonus|limited stock|bundle|lot of|pack of|sale\b|clearance|&(?:#\d+|\w+);|再販|中古|予約|特典|[\u0000-\u001f]/i.test(row.name)) return "待核版本";
  if(!row.info.scale&&!row.info.size&&!row.info.material) return "待补规格";
  return "";
}

export function detailCode(r,d) {
  if(d.id!==r.pid || d.handle!==r.page.split("/").pop() || d.vendor!==r.vendor ||
     d.title!==r.title || d.variants?.length!==1 || d.variants[0].id!==r.vid) throw Error("详情或版本变动");
  return gtin(d.variants[0].barcode);
}

export function official(r) {
  return (r.k==="kot"&&r.brand==="寿屋") || (r.k==="good"&&["Good Smile","Max Factory","Good Smile Arts Shanghai"].includes(r.brand));
}

const key=s=>normalize(s).replace(/[^\p{L}\p{N}]/gu,"");
export function compatible(a,b) {
  if(a.k===b.k || a.brand!==b.brand || a.productType!==b.productType || line(a)!==line(b) ||
     (a.info.scale && b.info.scale && a.info.scale!==b.info.scale)) return false;
  if(a.code && b.code && a.code!==b.code) return false;
  // 品番只接受厂商核实的独立字段，不把店铺 SKU、机体编号当品番。
  if(a.productNo && b.productNo && a.productNo!==b.productNo)return false;
  const grade=r=>r.name.normalize("NFKC").match(/\b(MGEX|MGSD|MG|HG(?:UC|CE|AC|FC|IBO)?|PG|RG)\b/i)?.[1].toUpperCase().replace(/^HG.*/,"HG");
  if(grade(a)&&grade(b)&&grade(a)!==grade(b))return false;
  const version=r=>r.name.match(/(?:ver\.?|v)\s*(\d+\.\d+)/i)?.[1];
  if(version(a)&&version(b)&&version(a)!==version(b))return false;
  if((a.code && gtin(a.code) && gtin(a.code)===gtin(b.code)) ||
    (a.brand==="万代" && /^\d{7}$/.test(a.productNo) && a.productNo===b.productNo))return true;
  const words=r=>new Set(r.name.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(w=>
    !/^(?:bandai|gundam|gunpla|girl|model|plastic|figure|scale|kit|action|spirits|grade|ver|toys|high|real|master|figma|kotobukiya|device|megami|\d+)$/.test(w)));
  return key(a.name)===key(b.name)||[...words(a)].some(w=>words(b).has(w));
}

// 渠道经常把 IP 名移到标题末尾。保留数字和版本词，仅忽略通用商品后缀。
function orderedTerms(name) {
  const terms=name.normalize("NFKC").toLowerCase().match(/[a-z0-9]+/g)??[];
  const parts=terms.filter(t=>!["model","kit","plastic","figure","action"].includes(t));
  return parts.length>=3 && parts.join("").length>=12 ? parts.sort().join(" ") : "";
}
export function identities(kits) {
  const catalogTerms=new Set();
  const numbers=new Set(),ids=new Set(),names=new Set(),pages=new Set(),codes=new Set(),titles=new Map();
  const packaging=new Set();
  function add(kit) {
    ids.add(kit.id);
    if(kit.productNo)numbers.add(kit.brand+":"+kit.productNo);
    for(const url of [kit.sourceUrl,kit.manualUrl]) if(url) pages.add(url.includes("bandaispirits.co.jp/products/search/detail.php")?url:url.split("?")[0]);
    for(const name of [kit.name,kit.englishName]) if(name) names.add(key(name));
    // 同一发行版可有多种包装。条码只用于拦截重复候选，不能据此改写型号编号。
    for(const value of [kit.jan,...String(kit.extraBarcodes??"").split(/\s+/)]) {
      const code=gtin(value);
      if(code)packaging.add(code);
    }
    // 旧批次的条码也可能只存于别名或官网路径。
    for(const field of [kit.aliases,kit.sourceUrl?.split("/").pop()]) {
      for(const value of String(field??"").match(/(?<!\d)\d{12,13}(?!\d)/g)??[]) {
        if(gtin(value)) codes.add(gtin(value));
      }
    }
    if(!titles.has(kit.brand)) titles.set(kit.brand,[]);
    for(const v of [kit.name,kit.aliases,kit.englishName,kit.sourceUrl?.split("/").pop()]) {
      if(!v)continue;
      titles.get(kit.brand).push(key(v));
      const terms=orderedTerms(v);
      if(terms)catalogTerms.add(kit.brand+":"+terms);
    }
  }
  function has(r) {
    if(r.productNo && numbers.has(r.brand+":"+r.productNo))return true;
    const code=r.code&&gtin(r.code);
    if(code&&(packaging.has(code)||codes.has(code)))return true;
    const name=key(r.name);
    return catalogTerms.has(r.brand+":"+orderedTerms(r.name))||ids.has(rowId(r))||pages.has(r.page)||names.has(name)||
      (name.length>=8&&titles.get(r.brand)?.some(t=>t.includes(name)||(t.length>=8&&name.includes(t))));
  }
  for(const kit of kits) add(kit);
  return {add,has,hasPage:page=>pages.has(page),
    needsBarcodeReview:r=>!pages.has(r.page)&&packaging.has(gtin(r.code))};
}
