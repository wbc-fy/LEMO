import {parse} from "node-html-parser";
import {dayOf,sameTitle} from "./price-tiers.mjs";

export function windowStart(day){
  const d=new Date(day+"T00:00Z");
  d.setUTCFullYear(d.getUTCFullYear()-1);
  if(!day.endsWith("-02-29")) d.setUTCDate(d.getUTCDate()+1);
  return d.toISOString().slice(0,10);
}

export function dealId(url){
  return /^https:\/\/(?:www|m)\.smzdm\.com\/p\/(\d{6,12})\/$/.exec(url)?.[1];
}

export function listings(html){
  return parse(html).querySelectorAll(".card-youhui-r").map(a=>{
    const link=a.querySelector(".cy-title");
    return {url:link?.attributes.href,title:link?.text.trim(),amount:a.querySelector(".cy-price")?.text.trim(),
      time:a.querySelector(".cy-bottom-l-time")?.text.trim()};
  }).filter(r=>dealId(r.url)&&r.title&&r.amount);
}

const clean=s=>s.normalize("NFKC").toUpperCase().replace(/^(?:(?:移动端|88VIP|PLUS会员|百亿补贴|今日必买)[、:： ]+)+/,"")
  .replace(/好价爆料$/,"").replace(/\s/g,"");
const exclude=/定金|订金|尾款|二手|盲盒|充电|夜灯|鼠标垫|钥匙扣|灯组|配件|展示盒|水贴|补件|未启动|失活|未激活|休眠|预售|预定|预订|加工|改色|仅展示|随机|代工|头像|胸像|发光头|多款|混售|任选|补款/;

// 只有同一型号唯一命中才进入详情复核。人工核过的标题也不能跨版本复用。
export function matcher(kits,verified){
  const known=new Map();
  for(const r of verified){
    const key=clean(r.title);
    if(!known.has(key)) known.set(key,new Set());
    known.get(key).add(r.kit);
  }
  return title=>{
    if(!title||exclude.test(title)) return;
    const ids=new Set(known.get(clean(title)));
    for(const k of kits) if(sameTitle(k,title)) ids.add(k.id);
    const [id]=ids;
    if(ids.size===1&&kits.some(k=>k.id===id)) return id;
  };
}

export function inspectDeal(row,html,now){
  const graph=[];
  for(const el of parse(html).querySelectorAll('script[type="application/ld+json"]')){
    try {graph.push(...JSON.parse(el.innerHTML)["@graph"]);} catch { /* 缺失结构化证据时不采信 */ }
  }
  const items=graph.filter(x=>x?.["@type"]==="Product");
  const articles=graph.filter(x=>x?.["@type"]==="Article");
  if(items.length!==1||articles.length!==1) return {reason:"详情结构不明"};
  const [p]=items,[article]=articles,o=p.offers;
  const id=dealId(row.url);
  if(!id||dealId(o?.url)!==id||dealId(article.mainEntityOfPage?.["@id"])!==id||
    !p.name||!article.headline||clean(p.name)!==clean(row.title)||clean(p.name)!==clean(article.headline))
    return {reason:"链接或标题不一致"};
  const amount=/^(\d+(?:\.\d{1,2})?)元/.exec(row.amount)?.[1];
  if(!amount||!Number(amount)||Number(amount)!==Number(o.price)||o.priceCurrency!=="CNY"||!o.seller?.name)
    return {reason:"金额或商家不一致"};
  const date=article.datePublished,at=Date.parse(date);
  if(!/(?:Z|[+-]\d\d:\d\d)$/.test(date)||!Number.isFinite(at)||at>now||dayOf(at)<windowStart(dayOf(now)))
    return {reason:"发布日期不在窗口内"};
  return {kit:row.kit,id,url:"https://m.smzdm.com/p/"+id+"/",title:p.name,
    amount,shop:o.seller.name,date,at,currency:"CNY",label:row.amount};
}
