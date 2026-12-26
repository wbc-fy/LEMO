// 只从注册目录发现商品，所有后续请求同样校验路径，禁止跟随重定向。
const btc = "https://www.btctoy.cn";
const hot = "https://www.hottoys.jp";
const shop = "https://cdn.shopify.com/s/files/1/";
export const makers = {
  ice: {brand:"冰感工作室", site:"Bow Tie Cat Toys", alias:"冰感", feeds:[btc+"/brand.html?bid=80"]},
  hot: {brand:"Hot Toys", site:"Hot Toys 日本", alias:"HotToys 热玩具", feeds:["mms","tms"].map(line=>hot+"/item/hottoys/"+line+"/")},
  three: {brand:"threezero", site:"Toy Dojo", alias:"Three Zero", vendor:"threezero",
    origin:"https://toydojo.com", collection:"/collections/threezero", cdn:"0564/2783/9650"},
  inart: {brand:"INART", site:"INART", alias:"INART", vendor:"inart",
    origin:"https://global.inart.studio", cdn:"0676/2378/0490"},
  good: {brand:"Good Smile", site:"Good Smile US", alias:"好微笑 GSC Good Smile Company", vendor:"good smile company",
    origin:"https://www.goodsmileus.com", cdn:"0533/2434/9616"}
};

export function catalogs(key,page) {
  const m=makers[key];
  if (!Number.isInteger(page)||page<1||page>999) throw Error("页码超限");
  if (key==="ice") return page===1 ? m.feeds : [];
  if (key==="hot") return m.feeds.map(url=>page===1?url:url+"index_"+page+".php");
  return [m.origin+(m.collection||"")+"/products.json?limit=100&page="+page];
}

const clean = s => s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&amp;/g,"&")
  .replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g," ").trim();
const first = (text,pattern) => text.match(pattern)?.[1]?.trim();
const distinct = urls => [...new Set(urls)];

/** @returns {{page:string,title?:string,description?:string,urls?:string[],issue?:string}[]} */
export function discover(key,body) {
  const m=makers[key];
  if(key==="ice") return distinct([...body.matchAll(/href="(\/brand\/\d+\.html)" title="冰感工作室[^"]+"/g)]
    .map(match=>btc+match[1])).map(page=>({page}));
  if(key==="hot") return distinct([...body.matchAll(/<h3><a href="(https:\/\/www\.hottoys\.jp\/item\/view\/\d{13}\.php)">/g)]
    .map(match=>match[1])).map(page=>({page}));
  const rows=[];
  for(const p of JSON.parse(body).products){
    if(p.vendor?.trim().toLowerCase()!==m.vendor || !/^[a-z0-9_-]+$/i.test(p.handle)) continue;
    if(/accessor(y|ies)|outfit set|face plate|plush|keychain|replacement|doll eyes|doll clothes|parts set|stand only/i.test(p.title)) continue;
    if(key==="good"&&!/\b(Nendoroid|POP UP PARADE|figma)\b/i.test(p.title)) continue;
    if(key==="inart"&&!/1\/6 Collectible Figure/i.test(p.title)) continue;
    if(key==="three"&&!/figure|DLX|FigZero|ROBO-DOU|Premium/i.test(p.title)) continue;
    const editions=distinct(p.variants.map(v=>v.title.split("|")[0].trim().replace(/^(Full Payment|Deposit)$/i,"")));
    const urls=p.images.filter(i=>Math.max(i.width,i.height)>=900&&i.src.startsWith(shop+m.cdn+"/")).map(i=>i.src);
    rows.push({page:m.origin+"/products/"+p.handle,title:clean(p.title),urls,description:clean(p.body_html||""),
      issue:editions.length!==1?"存在多个版本，需拆分核对":undefined});
  }
  return rows;
}

export function imageAllowed(key,url){
  if(typeof url!=="string") return false;
  if(key==="ice") return /^https:\/\/www\.btctoy\.cn\/upfile\/prod\/[a-f0-9]+\.jpe?g$/i.test(url);
  if(key==="hot") return /^https:\/\/www\.hottoys\.jp\/catalog\/swfdata\/ht\d+\/imgview_image\/up_\d+\.jpg$/.test(url);
  return url.startsWith(shop+makers[key].cdn+"/") &&
    /^(files|products)\/[\w.%+-]+\.(?:png|webp|jpe?g)(?:\?v=\d+)?$/i.test(url.slice((shop+makers[key].cdn+"/").length));
}

function fields(html,tag,cell){
  const pairs=new RegExp("<"+tag+"[^>]*>(.*?)</"+tag+">\\s*<"+cell+"[^>]*>(.*?)</"+cell+">","gs");
  return Object.fromEntries([...html.matchAll(pairs)].map(m=>[clean(m[1]),clean(m[2])]));
}

export async function detail(key,card,load) {
  if(card.issue) throw Error(card.issue);
  const m=makers[key], html=await load(card.page);
  const title=clean(first(html,/<title[^>]*>([\s\S]*?)<\/title>/i)||"");
  let name=card.title, line, productNo, urls=card.urls, scale, size, material, series, sculptor, finish, contents;
  if(key==="ice"){
    if(!title.startsWith("冰感工作室")||!/(?:成品|可動人偶|可动人偶)/.test(title)||/單兵版.*小隊版|单兵版.*小队版|配件|零件|替換|替换/.test(title)) throw Error("冰感版本或品类待核");
    name=title.split("--")[0].replace(/^冰感工作室\s*/,"").replace("蟲系列","虫系列");
    line=/[蟲虫]系列|VERMIN/i.test(name)?"虫系列":undefined;
    const text=clean(html);
    scale=first(text,/比例：\s*(1\/\d+)/);
    size=first(text,/尺寸：(?:高|體長)約\s*(\d+mm)/i);
    material=first(text,/材質：\s*([A-Z、金屬]+)/)?.replaceAll("金屬","金属");
    finish="涂装成品";
    urls=[...html.matchAll(/href="(\/upfile\/prod\/[a-f0-9]+\.jpg)"/gi)].map(x=>btc+x[1]);
  } else if(key==="hot"){
    const spec=fields(html,"th","td");
    productNo=spec["シリーズ番号"];
    if(!/^([MT]M)#\d+[a-z0-9-]*$/i.test(productNo)||!spec["メーカー"]?.includes("ホットトイズ")||
      !card.page.endsWith("/"+spec["バーコード番号"]+".php")) throw Error("系列号或厂商与目录不符");
    line=productNo.startsWith("MM")?"MMS":"TMS";
    scale=first(spec["スケール"]||"",/^(1\/\d+)/);
    const en=first(html,/<p>(?:Movie|Television) Masterpiece[^<]*?:\s*([^<]+)<\/p>/i);
    name=en?clean(en):title.split("|")[0].split("』").pop().replace(/^.*?フィギュア\s*/,"");
    series=first(title,/『(.*?)』/);
    size=spec["サイズ"]?.replace("高さ約","高约 ");
    const joints=first(spec["可動ポイント"]||"",/^(\d+)箇所/);
    if(joints) finish=joints+" 处可动";
    const id=first(html,/imgview\.php\?product_id=(ht\d+)&thum_id=1"/);
    if(!id||!scale||!name) throw Error("缺少详情图库或比例");
    const gallery=await load(hot+"/catalog/flash/imgview.php?product_id="+id+"&thum_id=1");
    urls=[...gallery.matchAll(/(\/catalog\/swfdata\/ht\d+\/imgview_image\/up_\d+\.jpg)"/g)]
      .filter(x=>x[1].includes("/"+id+"/")).map(x=>hot+x[1]);
  } else {
    const plain=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
    if(!plain(title).includes(plain(name))) throw Error("商品标题不符");
    if(key==="good"){
      const spec=fields(html.split('id="specificationsContent"')[1]?.split("</dl>")[0]||"","dt","dd");
      if(spec.Manufacturer!=="Good Smile Company") throw Error("制造商非 Good Smile Company");
      const t=spec.Specifications||"";
      if(!/figure|complete product/i.test(t)) throw Error("非独立人偶");
      line=/\bfigma\b/i.test(name)?"figma":/POP UP PARADE/i.test(name)?"POP UP PARADE":/Nendoroid Doll/i.test(name)?"黏土人 Doll":"黏土人";
      size=first(t,/(\d+\s*mm)(?: \([^)]*\))? in height/i);
      scale=/non-scale/i.test(t)?"无固定比例":first(t,/(1\/\d+)[ -]scale/i);
      if(/plastic/i.test(t)) material="塑料";
      if(/stand included/i.test(t)) contents="含底座";
      series=spec.Fandom;
      sculptor=spec.Sculptor;
      if(series&&name.length>60&&name.includes(" - ")) name=name.slice(name.indexOf(" - ")+3);
    } else if(key==="inart"){
      const t=clean(html);
      if(!/Manufacturer:\s*INART/i.test(t)) throw Error("缺少 INART 制造商信息");
      line="1/6 收藏人偶";
      if(name.length>60) name=name.replace(/ Collectible Figure$/i,"");
      if(name.length>60&&name.includes(" - ")) {
        series=name.split(" - ")[0];
        name=name.slice(name.indexOf(" - ")+3);
      }
      scale="1/6";
      material=first(t,/Material:\s*([A-Za-z ,.-]{3,100}?)\s*Product Size:/i)?.replace(/,? etc\.?$/,"");
      size=first(t,/Size \(without base\):\s*([\d. cm*×x]+cm)/i);
      if(size) size+="（不含底座）";
      const blocks=html.match(/<section class="responsive-images">[\s\S]*?<\/section>/g)||[];
      urls=blocks.flatMap(block=>[...block.matchAll(/<img\s+src="([^"]+)"/g)].map(x=>x[1])).filter(u=>!u.includes("/price_"));
    } else {
      const t=card.description;
      name=name.replace(/^threezero\s*(- )?/i,"").replace(/ (PRE-ORDER|\[Holiday Sale \d+\])$/i,"");
      line=first(name+" "+t,/\b(MDLX|DLX|FigZero S|FigZero|ROBO-DOU|Premium)\b/i);
      scale=first(name+" "+t,/\b(1\/\d+)(?:th)?\s/i);
      size=first(t,/(\d+(?:\.\d+)?\s*cm)(?: \([^)]*\))?\)?\s*(?:tall|in height)/i);
      material=first(t,/Materials?\s*[:：]?\s*((?:ABS|PVC|POM|PC|die-cast|alloy|metal|fabric|zinc|[ ,/&+、-]){4,100})/i)?.replace(/[, ]+$/,"");
      if(!line||!(scale||size||material)) throw Error("系列或参数待核");
    }
  }
  const info=Object.fromEntries(Object.entries({scale,size,series,material,sculptor,finish,contents,sku:productNo})
    .filter(([,v])=>v&&v.length<=300));
  if(!name||name.length>60||!Object.keys(info).length) throw Error("名称过长或参数不足");
  const kit={brand:m.brand,name,sourceUrl:card.page,productType:"成品",aliases:[m.alias,line,series].filter(Boolean).join(" ").slice(0,160),
    ...(scale?.startsWith("1/")?{scale}:{}),...(productNo?{productNo}:{})};
  return {kit,info,site:m.site,urls:distinct(urls.filter(url=>imageAllowed(key,url)))};
}
