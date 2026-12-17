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
  const words=r=>new Set(r.name.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(w=>
    !/^(?:bandai|gundam|gunpla|girl|model|plastic|figure|scale|kit|action|spirits|grade|ver|toys|high|real|master|figma|kotobukiya|device|megami|\d+)$/.test(w)));
  return key(a.name)===key(b.name)||[...words(a)].some(w=>words(b).has(w));
}

export function identities(kits) {
  const ids=new Set(),names=new Set(),pages=new Set(),codes=new Set(),titles=new Map();
  function add(kit) {
    ids.add(kit.id);
    for(const url of [kit.sourceUrl,kit.manualUrl]) if(url) pages.add(url.split("?")[0]);
    for(const name of [kit.name,kit.englishName]) if(name) names.add(key(name));
    if(gtin(kit.jan)) codes.add(gtin(kit.jan));
    if(!titles.has(kit.brand)) titles.set(kit.brand,[]);
    for(const v of [kit.name,kit.aliases,kit.englishName,kit.sourceUrl?.split("/").pop()]) {
      if(v) titles.get(kit.brand).push(key(v));
    }
  }
  for(const kit of kits) add(kit);
  return {add,has(r) {
    const name=key(r.name);
    return ids.has(rowId(r))||pages.has(r.page)||names.has(name)||codes.has(r.code)||
      (name.length>=8&&titles.get(r.brand)?.some(t=>t.includes(name)||(t.length>=8&&name.includes(t))));
  }};
}
