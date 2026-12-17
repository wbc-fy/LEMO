import accounts from "../../src/lib/weiboAccounts.json" with {type:"json"};
import {kitLines} from "../../src/lib/kitLines.ts";

// 人工核对特殊排版与限定版本。运行时仍须从原帖核对作者、正文锚点和高清图。
export const reviewed={
  "5354615157034063":["7741654964","交错战线 绯猁",["产品名称：绯猁","交错战线","拼装可动模型","1/12","人物高约164mm","PVC、ABS、POM","官方定价：220"],
    {scale:"1/12",size:"人物高约 164 mm",material:"PVC、ABS、POM",price:"官方定价 ￥220"}],
  "5310403841884173":["7772681952","萝莎计划 星花百合 赤血·百合 会场限定版",["星花百合会场限定版-赤血·百合","零售价：218元","限定专色烫金底座"],
    {price:"零售价 ￥218",contents:"含限定专色烫金底座、限定水贴"}],
  "5120566597520311":["7483371607","七宗罪 嫉妒",["「嫉妒」正式登场","双头犬「奥特休斯」体长达280MM","瑟茜之镰","5个预涂装表情"],
    {scale:"1/10",size:"双头犬奥特休斯体长 280 mm",contents:"含 5 个预涂装表情、瑟茜之镰、双头犬奥特休斯"}],
  "5346756058680790":["7483371607","解限机 矛隼与黑豹 WF2026 上海限定套装",["解限机－矛隼/黑豹","双机娘套装","会场限定","花嫁-黑豹","低可视-矛隼"],
    {contents:"花嫁版黑豹、低可视版矛隼、专属限量典藏编号卡"}],
  "5361893246241157":["5160931013","A.T.K.GIRL 流云仙子·仙鹤",["流云仙子·仙鹤","拼装模型","ATKGIRL","18 CM","ABS/PVC","标准版179/御藏版189","31 板"],
    {size:"站姿头顶高 18 cm",material:"ABS、PVC",price:"标准版 ￥179，御藏版 ￥189",contents:"共 31 板，御藏版另附御藏卡"}],
  "5214819483386962":["5160931013","永恒白昼 岭王醒狮 彩透版",["彩透版岭王醒狮","168元","1/12","16.5cm","ABS、PVC、电子件","拼装模型"],
    {scale:"1/12",size:"头顶高约 16.5 cm",price:"展会售价 ￥168",material:"ABS、PVC、电子件"}],
  "4374485723139156":["5160931013","A.T.K.GIRL 阿拉克涅 ARACHNE",["A.T.K. GIRL","ARACHNE▲阿拉克涅","1/12比例，拼装版"],{scale:"1/12"}]
};
// 九宫格切片、展位图和超大图不作首图。锚定已核对的原图文件，原帖换图后暂停。
const selected={
  "5354615157034063": [
    "008rVc6Egy1ii33f4rrx3j30u05pib2b.jpg",
    "008rVc6Egy1ii33f5hv53j30u07p0e84.jpg",
    "008rVc6Egy1ii33f6hdv4j30u0855hdw.jpg"
  ],
  "5310403841884173": [
    "008u1nDWgy1ie6xgj5sw8j31jk2bchdt.jpg",
    "008u1nDWgy1ie6xgjaqehj31jk2bcnpd.jpg",
    "008u1nDWgy1ie6xgjh52tj31jk2bcnpd.jpg"
  ],
  "5120566597520311": [
    "008arsO3gy1hxde0hhymrj30j62mdtxc.jpg",
    "008arsO3gy1hxde0gzw4aj30j62mkay0.jpg",
    "008arsO3gy1hxde0g5gr1j30j612n11c.jpg"
  ],
  "5346756058680790": [
    "008arsO3gy1iheya27530j34xs3ajkjr.jpg",
    "008arsO3gy1iheya1in0aj34xs3aju14.jpg",
    "008arsO3gy1ihey9ybuktj34xs3ajkjq.jpg"
  ]
};
const clean=s=>s.replace(/<[^>]+>|&nbsp;|\u200b/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
export const postUrl=id=>"https://www.sina.cn/news/detail/"+id+".html";
export function discover(uid,html){
  if(!html.includes("<title>"+accounts[uid][1]+"的微博_新浪新闻</title>"))throw Error("账号不匹配");
  const posts=[];
  for(const m of html.matchAll(/<a class="post-link" href="\/news\/detail\/(\d{16})\.html">([\s\S]*?)<\/a>/g)){
    const preview=clean(m[2].match(/class="post-text">([\s\S]*?)<\/div>/)?.[1]??"");
    if(!preview||/玩家返图|中奖名单|抽奖结果|转发微博|灰模|补件通知|微博官方唯一抽奖工具|感谢@|转发了@/.test(preview))continue;
    const priority=/产品名称|产品信息|产品详情|比例[：:]|产品尺寸|产品一览/.test(preview)?3:
      /开售|预售|预定|发售|售价|开订/.test(preview)?2:/机甲|机娘|拼装|可动模型|3MIN/i.test(preview)?1:0;
    if(priority)posts.push({id:m[1],preview,priority});
  }
  return posts;
}

function structured(text,brand){
  // 和模线的长文将系列放在文末的《》内，必须与产品名称紧邻。
  if(brand==="和模线"&&text.includes("【产品详情】")&&!text.includes("产品名称")){
    const product=text.match(/【产品详情】.{0,100}?名称[:：]\s*([^\s]+)\s+高度[:：]/)?.[1];
    const lines=[...text.matchAll(/和模线《([^》]{2,14})》[-－]([^】]+)拼装模型】/g)];
    if(product&&lines.length===1&&lines[0][2]===product)
      text=text.replace("【产品详情】","产品名称："+lines[0][1]+" "+product+" 产品详情 ");
  }
  const names=[...text.matchAll(/产品名称\s*[:：]\s*([^【#★\n]+?)(?=\s+(?:出品|品牌|产品|比例|尺寸|材质|站姿|建议|售价|类型|类别))/g)];
  const name=names[0]?.[1];
  if(names.length!==1||text.split("产品名称").length!==2||!name||!/^[\p{L}\d·•. -]{2,48}$/u.test(name)||
    /限定|套装|异色|特别版|再版|复刻|配件包|扩展包|标准版|豪华版|返图|灰模|中奖名单|转发微博|概念设计|玩家投稿|感谢@|试模|非卖品|开发中|改造作品/.test(text))throw Error("待核名称或版本");
  const kind=text.match(/(?:产品类型|类别)\s*[:：]\s*(拼装|成品)(?:可动)?模型/);
  const scale=text.match(/比例\s*[:：]\s*(1\/[1-9]\d?)(?![\d.])/i)?.[1];
  const size=text.match(/(?:站姿高度|人物高|头顶高)\s*[:：]?\s*(约?\s*\d{1,3}(?:\.\d+)?\s*[cm]m)/i)?.[0];
  if(!kind||(!size&&!scale)||!/机甲|机娘|机体|装甲|机器人|ATK[. ]?GIRL/i.test(text))throw Error("待核类型或规格");
  return {name,productType:kind[1],info:{scale,size}};
}

export function inspectPost(uid,id,html){
  if(!Object.hasOwn(accounts,uid)||!/^\d{16}$/.test(id))throw Error("非指定账号");
  const [brand,author]=accounts[uid],page=postUrl(id);
  const graph=JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]??"{}")["@graph"];
  const crumbs=graph?.find(x=>x["@type"]==="BreadcrumbList")?.itemListElement;
  if(crumbs?.[1]?.item!==page||crumbs?.[2]?.item!=="https://weibo.com/u/"+uid||crumbs[2].name!==author||
    html.match(/class="username">\s*<span>([^<]+)<\/span>/)?.[1]!==author)throw Error("原帖或作者不匹配");
  const article=html.match(/<article class="article-content">([\s\S]*?)<\/article>/)?.[1]??"";
  const text=clean(article.split('<div class="image-grid">')[0]);
  const review=reviewed[id];
  if(review&&(uid!==review[0]||!review[2].every(x=>text.includes(x))))throw Error("原帖信息变更");
  const {name,productType,info}=review?{name:review[1],productType:"拼装",info:review[3]}:structured(text,brand);
  const series=kitLines({brand,name,productType,grade:"other"})[0];
  if(!series||series==="其他系列")throw Error("待核产品线");
  const grid=article.match(/<div class="image-grid">([\s\S]*?)<\/div>/)?.[1]??"";
  const urls=new Set();
  for(const m of grid.matchAll(/<img src="https?:\/\/(wx[1-4]\.sinaimg\.cn)\/(?:middle|large|orj\d+)\/([a-zA-Z0-9]+\.jpg)"/g))
    urls.add("https://"+m[1]+"/large/"+m[2]);
  if(urls.size<2)throw Error("原帖多图不足");
  const picks=selected[id]?.map(file=>[...urls].find(url=>url.endsWith("/"+file)))??[...urls];
  if(picks.some(url=>!url))throw Error("官图已变更");
  return {brand,name,productType,page,site:"微博 · "+author,info:{...info,series},photos:picks.map(url=>[url])};
}
