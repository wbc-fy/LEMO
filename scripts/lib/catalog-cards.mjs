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

export const clean = s=>s.replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g," ").trim();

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
