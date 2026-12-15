import { collectedSchema } from "../../src/lib/modelSync.ts";
import { product } from "./model-sources.mjs";

// URL 只从固定的厂商目录构造。每轮查首页，同时按游标回填一页历史商品。
export const candyUrl = "https://www.bandai.co.jp/candy/brand/brand99/index.html";
const manual = "https://manual.bandai-hobby.net";
const koto = "https://kotobukiya-us.com";
const cang = "https://www.cangtoys.com";
export const catalogs = [
  {brand:"万代", url:manual+"/", paged:true},
  ...["main-plastic-models","figures"].map(key=>({brand:"寿屋",key,url:koto+"/collections/"+key,paged:true})),
  ...[["pzjj","拼装模型"],["pzjn","拼装机娘"],["cpjn","成品机娘"],["bxjj","变形机甲"]]
    .map(([key,title])=>({brand:"藏玩阁",title,url:cang+"/product_"+key+".html"})),
];

const clean = s=>s.replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g," ").trim();

export function catalogCards(feed, html) {
  const cards=[];
  if (feed.brand==="万代" && /<title>\s*バンダイプラモデルWEB取説/.test(html)) {
    for(const block of html.split('class="bl_result_item"').slice(1)){
      const path=block.match(/href="(\/menus\/detail\/\d+)"/)?.[1];
      const image=block.match(/<img src="([^"]+)"/)?.[1];
      const name=block.match(/class="bl_result_name">\s*([^<]+)/)?.[1];
      const english=block.match(/class="bl_result_name_en">([^<]+)/)?.[1];
      if(!path || !image || !name) continue;
      cards.push({name:clean(name).normalize("NFKC"),image,sourceUrl:manual+path,englishName:clean(english||"")});
    }
  }
  if (feed.brand==="寿屋" && html.match(/<title>(Model Kits|Figures) &ndash; (?:Page \d+ &ndash; )?KOTOBUKIYA US ONLINE<\/title>/)?.[1]===(feed.key==="figures"?"Figures":"Model Kits")) {
    for(const [,block] of html.matchAll(/<product-card\b([^]*?)<\/product-card>/g)){
      const m=block.match(/href="\/collections\/([\w-]+)\/products\/(\d+)" aria-label="([^"]+)"/);
      const img=block.match(/<img [^>]*?\bsrc="(\/\/kotobukiya-us\.com\/cdn\/shop\/files\/[^"]+)"/);
      if(m?.[1]!==feed.key || !img) continue;
      cards.push({name:clean(m[3]),image:"https:"+clean(img[1]),sourceUrl:koto+"/products/"+m[2]});
    }
  }
  if(feed.brand==="藏玩阁" && html.includes("<title>"+feed.title+"-藏玩阁")){
    for(const [,sourceUrl,name,alt,image] of html.matchAll(/href="(https:\/\/www\.cangtoys\.com\/products\/\w+\.html)"[^>]*title="([^"]+)"><img alt="([^"]+)" src="([^"]+)"/g)){
      if(name===alt) cards.push({name:clean(name),image,sourceUrl});
    }
  }
  if(!cards.length) throw Error("未匹配厂商目录或商品卡片");
  return cards;
}

export function officialProduct(feed,card,detail=""){
  const {name,sourceUrl,image,englishName}=card;
  const {brand}=feed;
  if(/\bparts?\b|dress up body|decal|option set|weapon unit|modeling support|dress-up body|body set|hand set|face set|hair set|effect parts|display stand|配件|特效件|オプション|ウェポン|アーマーセット|拡張|セット|セット用|パーツ|専用機用|武器|換装|ユニット|ウェポンズ|ベース用|装備のみ|\.\.\.$/i.test(name))
    throw Error("需核对本体与配件");
  if(brand==="万代"){
    const grade=name.match(/^(HG|RG|MGEX|MG|PG)(?:UC|CE|AC|FC|BF|IBO)?\s/)?.[1];
    const scale=name.match(/\b1\/\d{1,4}\b/)?.[0];
    if(!grade || !scale) throw Error("等级或比例待核");
    const productNo=detail.match(/品番\s*<span class="bl_detail_box_title_en">[^]*?<\/dt>\s*<dd class="bl_detail_box_txt">(\d{7})<\/dd>/)?.[1];
    if(!detail) return null;
    // 旧目录缩略图有时用说明书页面编号命名。品番只取详情字段。
    const cover=detail.match(/<img src="(https:\/\/bandai-hobby\.net\/images\/(\d+)(?:_\w+)?\.jpe?g)" alt="([^"]+)"/i);
    if(!cover || !productNo || cover[1]!==image || clean(cover[3]).normalize("NFKC")!==name ||
      (cover[2]!==productNo && cover[2]!==sourceUrl.split("/").pop()))
      throw Error("说明书品番与封面待核");
    return product({brand,name,grade,scale,productNo,sourceUrl,englishName,productType:"拼装",
      aliases:"BANDAI"+(/ガンダム|GUNDAM/i.test(name+" "+englishName)?" 高达 敢达":"")},image);
  }
  const productType=feed.key==="figures" || ["成品机娘","变形机甲"].includes(feed.title) ? "成品":"拼装";
  return product({brand,name,sourceUrl,productType,aliases:brand==="寿屋"?"KOTOBUKIYA 壽屋":"CANG-TOYS"},image);
}

// 说明书负责品番，商品目录负责图片。相同标题的不同再版不自动选择。
export function bandaiCover(row,html) {
  const normalize = text=>clean(text).normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const matches=[];
  for (const block of html.split('class="m_cardA"').slice(1)) {
    const card=block.split('class="m_cardA__contents"')[0];
    const path=card.match(/href="(\/products\/search\/detail\.php\?prd_id=\d+&grp_id=5325)"/)?.[1];
    const img=card.match(/<img src="([^"]+)" alt="([^"]+)"/);
    if(path && img && normalize(img[2])===normalize(row.kit.name))
      matches.push({image:img[1],imagePage:"https://www.bandaispirits.co.jp"+path});
  }
  if(matches.length!==1) throw Error("商品图未匹配或有多个版次");
  return collectedSchema.parse({...row,...matches[0]});
}

// 单体食玩按成品收录；整弹、组合装以及联动套装不拆成虚构单品。
export function candyCatalog(html) {
  if (!html.includes("<title>FW GUNDAM CONVERGE｜バンダイ キャンディ公式サイト")) throw Error("食玩目录不匹配");
  const rows=[];
  for (const [,sourceUrl,image,title] of html.matchAll(/<a href="(https:\/\/www\.bandai\.co\.jp\/candy\/products\/\d{4}\/\d+\.html)" class="hoverAction">\s*<span class="thumbImage thumbImageSquare"><img src="([^"]+)"[^>]+alt="(FW GUNDAM CONVERGE CORE [^"]+)"/g)) {
    if (/セット|＆|&amp;|コラボ/.test(title) || title.length>60) continue;
    const name=clean(title);
    const aliases = "万代食玩 高达 BANDAI CANDY " + (name.includes("サイコ・ガンダム") ? "精神力高达" : name.includes("フルアーマーZZ") ? "全装甲ZZ高达" : "");
    rows.push(product({brand:"万代",name,sourceUrl,productType:"成品",aliases:aliases.trim()},image));
  }
  if (!rows.length) throw Error("未匹配单体食玩");
  return rows;
}
