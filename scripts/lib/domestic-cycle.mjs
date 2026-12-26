import {domesticSources,domesticSource} from "../../src/lib/domesticSources.mjs";
import {kitLines} from "../../src/lib/kitLines.ts";
import {hotTopic} from "./model-focus.mjs";
import {rowId,buildGallery} from "./catalog-prepare.mjs";
import {normalize} from "../../src/lib/catalogRegistry.mjs";

const clean=s=>s.replace(/<[^>]+>|&nbsp;/g," ").replace(/\s+/g," ").trim();
const nukeSeries={"cyber-forest":"赛博森林",senlindexiatian:"森林的夏天",chufeng:"雏蜂",limited:"限定产品"};
const cangSeries={pzjn:"拼装机娘",cpjn:"成品机娘",pzjj:"拼装模型",bxjj:"变形机甲"};
const masks={
  nuke:/href="(\/(?:products\/[\w-]+|limited)\/\d+\.html)">([^<\n]+)<\/a>/g,
  moshow:/href="(\/yjzproduct\/[\da-f]+\.html)"[^>]*class="woocommerce-loop-product__title\s*"[^>]*>\s*<span class="title">([^<]+)<\/span>/g,
  motor:/href="(\/MN\w+\/\d+\.html)"[^>]*>\s*<img[^>]+>\s*<p>([^<]+)/g,
  cang:/href="https:\/\/www\.cangtoys\.com(\/products\/\w+\.html)"[^>]*title="([^"]+)"><img alt="\2"/g,
};

export function cards(k,feed,html) {
  const source=domesticSources[k],out=[];
  if(!source.feeds.includes(feed))return out;
  for(const [,path,label] of html.matchAll(masks[k])) {
    const page="https://"+source.host+path,title=clean(label);
    if(domesticSource(page)!==source||!title||title.length>95||/敬请期待|胸像|周边|充电|摆件|铜师傅|芝麻街|冰箱贴|盲盒|配件|武器包|支架|定金|补款|尾款/.test(title))continue;
    let name=title,series="",productType="拼装",sku="";
    if(k==="nuke"){
      series=nukeSeries[path.split("/").at(-2)];
      name=series+" "+title;
    }else if(k==="moshow"){
      series=title.match(/至臻X?级|卓越级|先锋级|精英级|匠心级/)?.[0];
      if(!series)continue;
      const model=title.replace(/【[^】]+】|MOSHOWTOYS|模寿|至臻X?级|卓越级|先锋级|精英级|匠心级|先祖效应|国创机甲|全新未拆封|系列|骨架|合金|手办|送礼|成品|模型|预售|展示|可动|全款|发光|超可动|变形|现货|机甲|带灯组|[·_\s]/gi,"");
      if(!/^[\u4e00-\u9fffA-Za-z0-9 ·（）-]{2,19}$/.test(model)||/套餐|赠品|组合/.test(model))continue;
      name=series+" "+model;
      productType="成品";
    }else if(k==="motor"){
      sku=title.match(/^MN[PQ]-[A-Z0-9-]+/)?.[0];
      if(!sku||!path.startsWith("/"+sku.slice(0,3)+"/"))continue;
      name=title.replace(/\s*\|\s*/," ");
      productType=sku.startsWith("MNP")?"拼装":"成品";
    }else{
      series=cangSeries[feed.slice(9,-5)];
      productType=series.startsWith("拼装")?"拼装":"成品";
    }
    const brand=source.brand;
    const line=kitLines({name,brand,productType,sourceUrl:page,productNo:sku,grade:"other"})[0];
    out.push({k,page,title,brand,name,productType,sku,series,line});
  }
  return out;
}

// 中文官网与旧进口目录的异名。没有版本凭据时保守待核。
const equivalents = {
  "飓风飞蝗":/Cyclone Hopper|叶风婵/i,"癫狼":/Mad Wolf|狂狼/i,"深渊歌姬":/人鱼|Siren|Mermaid/i,
  "夜影猎莺":/HARPY|Amelia/i,"天眼跃兔":/R\.?A\.?B\.?B\.?I\.?T/i,"狙击猎狐":/Sniper Fox|F\.O\.X/i,
  "至臻级 卫国公":/MCT-AP04|魏国公/i,
  "至臻级 梵天丸":/MCT-J03\b|伊达政宗/i,"至臻级 甲斐之虎":/MCT-J02\b|武田信玄/i,
};
export function duplicate(row,kits) {
  const alias=equivalents[row.k==="moshow"?row.name:row.title];
  const model=row.name.split(" ").slice(1).join("");
  return kits.some(v=>{
    if(v.id===rowId(row)||v.sourceUrl===row.page||v.manualUrl===row.page)return true;
    if(v.brand!==row.brand)return false;
    const text=[v.name,v.aliases,v.englishName,v.productNo].filter(Boolean).join(" ");
    if(alias?.test(text)||normalize(text).includes(normalize(row.name)))return true;
    if(row.sku&&text.toUpperCase().split(/[^A-Z0-9-]+/).includes(row.sku))return true;
    if(row.k==="nuke"&&text.includes(row.title))return true;
    if(row.k==="moshow"&&model.length>=2&&text.includes(model)){
      // 同机体的卓越级与至臻级分别发行，不能用另一等级的名称命中。
      const tier=v.name.match(/至臻X?级|卓越级|先锋级|精英级|匠心级/)?.[0];
      return !tier||tier===row.series;
    }
    return false;
  });
}

export function inspect(row,html) {
  const {k,page,title,brand,line,productType,series}=row,source=domesticSources[k];
  if(!source||domesticSource(page)!==source||source.brand!==brand||!line||line==="其他系列")throw Error("待核产品线");
  const info={series:line},heading=clean(html.match(/<title>([^<]+)<\/title>/i)?.[1]??"");
  let paths=[];
  if(k==="nuke"){
    const spec=clean(html.split("产品规格")[1]??"").split("查看说明书")[0];
    const sku=spec.match(/规格型号[：:]\s*([A-Z]{2}\d{4}[A-Z]?)(?!\w)/)?.[1];
    const size=spec.match(/产品高度[：:]\s*([^：]{1,45}?(?:cm|mm))(?=\s*产品配置)/i)?.[1];
    if(series==="限定产品"&&!spec.includes("产品名称："+title))throw Error("限定版本与规格不符");
    if(!(heading===title||heading.startsWith(title+"-"+series))||!spec.includes("拼装模型")||!sku||!size)throw Error("待核官网规格");
    info.sku=sku;info.size=size;
    paths=[...html.matchAll(/<a href="(\/static\/upload\/image\/\d+\/[\w-]+\.(?:webp|jpe?g|png))" target="_blank" title="点击查看大图"/gi)].map(m=>m[1]);
  }else if(k==="moshow"){
    const label=clean(html.match(/<div class="title-left">([^<]+)</)?.[1]??"");
    if(label!==title||!heading.startsWith(title+" &#8211; MOSHOWTOYS")||!title.includes(series))throw Error("官网型号不符");
    const price=clean(html.split('id="price-panel"')[1]?.split('data-pricetext=')[1]?.split("'>")[0]??"");
    if(/price-range/.test(html.split('id="price-panel"')[1]?.slice(0,160)??""))throw Error("多价格版本待核");
    const amount=price.match(/&yen;\s*([\d,]+(?:\.\d+)?)/)?.[1];
    if(amount)info.price="官网标价 ￥"+amount;
    if(title.includes("合金"))info.material="合金";
    if(!amount&&!info.material)throw Error("待补规格");
    paths=[...html.matchAll(/<img[^>]*\bwp-image-\d+[^>]*data-original="(\/wp-content\/uploads\/image\/\w+\.(?:jpe?g|webp|png))"/gi)].map(m=>m[1]);
  }else if(k==="motor"){
    if(clean(html.match(/<h1[^>]*>([^<]+)</)?.[1]??"")!==title||!html.includes(productType))throw Error("官网型号不符");
    info.sku=row.sku;
    paths=[...html.split("前往摩动核")[1]?.split("上一篇")[0]?.matchAll(/<img src="(\/static\/upload\/image\/\d+\/\w+\.(?:jpe?g|png|webp))"/gi)??[]].map(m=>m[1]);
  }else{
    const detail=clean(html).split("产品名称：")[1]?.split("在线咨询")[0]??"";
    if(heading!==title+"-藏玩阁"||!detail.includes("产品类型："+series))throw Error("官网型号不符");
    info.sku=detail.match(/产品编号：\s*([A-Z0-9-]+)/)?.[1];
    if(!info.sku)throw Error("待补品番");
    paths=[...html.split("同系列其他产品")[0].matchAll(/<img alt="([^"]+)" src="https:\/\/www\.cangtoys\.com(\/resource\/images\/\w+\.(?:jpe?g|png|webp))"/gi)].filter(m=>m[1]===title).map(m=>m[2]);
  }
  // 只对已逐张复核的官方文件调整排序，仍须出现在本款当次详情页。
  const preferred=new Set(["2024040716361351.jpg","2025021013433219.jpg","202504161323H5028AF64E034.jpg"]);
  const rank=path=>Number(preferred.has(path.split("/").pop()));
  const photos=[...new Set(paths)].filter(path=>!path.endsWith("/202412153956H91B5D277403D.jpg"))
    .sort((a,b)=>rank(b)-rank(a)).map(path=>["https://"+source.host+path]);
  if(photos.length<2)throw Error("官网高清图不足");
  return {info,photos};
}

export async function domesticCycle({db,get,now,hour,records,hashes,saveFor,summary,batch,kits}) {
  const started=batch.length,checked=summary.checked;
  db.exec("CREATE TABLE IF NOT EXISTS domestic(page TEXT PRIMARY KEY,row TEXT,reason TEXT,next INTEGER,seen INTEGER)");
  const upsert=db.prepare("INSERT INTO domestic VALUES(?,?,?,?,?) ON CONFLICT(page) DO UPDATE SET "+
    "next=CASE WHEN row=excluded.row THEN next ELSE 0 END,seen=excluded.seen,row=excluded.row");
  const paused=new Set();
  const cursor=db.prepare("INSERT OR REPLACE INTO cursor VALUES(?,?,?,?)");
  for(const [k,source] of Object.entries(domesticSources)) {
    const state=db.prepare("SELECT * FROM cursor WHERE k=?").get(k)??{page:0,next:0,head:0};
    if(state.next>now){paused.add(k);continue;}
    if(state.head>now)continue;
    const feed=source.feeds[state.page%source.feeds.length];
    try {
      const rows=cards(k,feed,(await get("https://"+source.host+feed)).toString());
      if(!rows.length)throw Error("无匹配商品");
      let fresh=0;
      for(const row of rows){
        const known=duplicate(row,records)||kits.has(row);
        if(!known)fresh++;
        upsert.run(row.page,JSON.stringify(row),known?"已收录":"",known?now+24*hour:0,now);
      }
      summary.sources[k]={feed,matched:rows.length,unmatched:fresh};
      cursor.run(k,(state.page+1)%source.feeds.length,0,now+hour);
    } catch(error) {
      summary.sources[k]=error.message.slice(0,80);
      const blocked=/HTTP (401|403|429)/.test(error.message);
      if(blocked)paused.add(k);
      cursor.run(k,(state.page+1)%source.feeds.length,blocked?now+6*hour:0,now+hour);
    }
  }
  const queue=db.prepare("SELECT row FROM domestic WHERE next<=? AND seen>? ORDER BY next,seen DESC").all(now,now-7*24*hour)
    .map(v=>JSON.parse(v.row)).sort((a,b)=>Number(!!hotTopic(b))-Number(!!hotTopic(a)));
  const update=db.prepare("UPDATE domestic SET reason=?,next=? WHERE page=?");
  for(const r of queue){
    if(batch.length>=summary.batchLimit||summary.checked-checked>=10||Date.now()-now>145000)break;
    if(paused.has(r.k))continue;
    if(duplicate(r,records)||kits.has(r)){update.run("已收录",now+24*hour,r.page);continue;}
    if(!domesticSources[r.k]||domesticSource(r.page)!==domesticSources[r.k])throw Error("非官网地址");
    summary.checked++;
    try {
      const {info,photos}=inspect(r,(await get(r.page)).toString());
      if(duplicate({...r,sku:info.sku},records)){update.run("已收录",now+24*hour,r.page);continue;}
      const gallery=await buildGallery(rowId(r),photos,get,saveFor(r),true);
      const images=gallery.flatMap(p=>[p.sha,p.thumb]);
      if(images.some(h=>hashes.has(h))||new Set(images).size!==images.length)throw Error("图片重复");
      const kit={id:rowId(r),name:r.name,brand:r.brand,sourceUrl:r.page,productType:r.productType,grade:"other"};
      if(info.sku)kit.productNo=info.sku;
      batch.push({kit,site:domesticSources[r.k].site,info,photos:gallery,proof:"official",evidence:"page",checkedAt:new Date().toISOString()});
      kits.add(kit);records.push(kit);
      for(const h of images)hashes.add(h);
      update.run("等待发布",now+600000,r.page);
    }catch(error) {
      if(/HTTP (401|403|429)/.test(error.message)) {
        paused.add(r.k);
        db.prepare("UPDATE cursor SET next=? WHERE k=?").run(now+6*hour,r.k);
      }
      update.run(error.message.slice(0,80),now+(/HTTP|fetch|timeout/i.test(error.message)?hour:24*hour),r.page);
    }
  }
  db.prepare("DELETE FROM domestic WHERE seen<?").run(now-90*24*hour);
  summary.domestic={ready:batch.length-started,checked:summary.checked-checked,
    queue:db.prepare("SELECT reason,count(*) AS n FROM domestic GROUP BY reason ORDER BY n DESC LIMIT 12").all()};
}
