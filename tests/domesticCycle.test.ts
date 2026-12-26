import {expect,it} from "vitest";
import {domesticSource} from "../src/lib/domesticSources.mjs";
import {cards,duplicate,inspect} from "../scripts/lib/domestic-cycle.mjs";

const nuke = '<a href="/products/chufeng/16.html">琉璃</a>';
const [r] = cards("nuke","/products/",nuke);
const images = [1,2,3].map(i=>'<a href="/static/upload/image/20241201/'+i+'.jpg" target="_blank" title="点击查看大图">').join("");
const spec = "<title>琉璃</title>产品规格 产品名称：琉璃 产品类型：拼装模型 规格型号：CF0110 产品高度：约16cm 产品配置：主体"+images;

it("只接收固定官网商品页，拒绝外链和路径冒用",()=>{
  expect(domesticSource(r.page)?.brand).toBe("Nuke Matrix");
  for(const suffix of ["?url=x","/../1.html","#test"]) expect(domesticSource(r.page+suffix)).toBeUndefined();
  expect(domesticSource(r.page.replace(".com/",".com.invalid/"))).toBeUndefined();
  expect(cards("nuke","/bad",nuke)).toEqual([]);
  expect(inspect(r,spec)).toMatchObject({info:{sku:"CF0110",size:"约16cm",series:"雏蜂"}});
  expect(()=>inspect(r,spec.replace("<title>琉璃","<title>其他"))).toThrow();
  expect(()=>inspect(r,spec.replaceAll("/static/","https://example.org/static/"))).toThrow();
  expect(()=>inspect(r,spec.replace("CF0110",""))).toThrow();
});

it("限定款标题与本体规格冲突时暂缓，普通版中英文异名去重",()=>{
  const [limited]=cards("nuke","/products/",'<a href="/limited/25.html">战争之影-Ver.霜寒迷彩</a>');
  expect(()=>inspect(limited,spec.replace("产品名称：琉璃","产品名称：战争之影"))).toThrow(/限定/);
  const [regular]=cards("nuke","/products/",nuke.replace("琉璃","飓风飞蝗"));
  expect(duplicate(regular,[{brand:r.brand,name:"Cyber Forest Cyclone Hopper"}])).toBe(true);
  expect(duplicate({...r,sku:"CF0110"},[{brand:r.brand,name:"别名",productNo:"CF0110"}])).toBe(true);
});

it("模寿保留产品线和版本，排除周边、多价格选项",()=>{
  const title="【展示】模寿MOSHOWTOYS 至臻级 梵天丸夜色版";
  const html='<a href="/yjzproduct/55169255.html" class="woocommerce-loop-product__title "><span class="title">'+title+'</span></a>';
  const [item]=cards("moshow","/productcategory/",html);
  expect(item).toMatchObject({name:"至臻级 梵天丸夜色版",line:"至臻级",productType:"成品"});
  const [regular]=cards("moshow","/productcategory/",html.replace("至臻级 梵天丸夜色版","卓越级 梵天丸"));
  expect(duplicate(regular,[item])).toBe(false);
  expect(duplicate(regular,[regular])).toBe(true);
  expect(cards("moshow","/productcategory/",html.replace("夜色版","胸像"))).toHaveLength(0);
  expect(()=>inspect(item,"<title>"+title+' &#8211; MOSHOWTOYS</title><div class="title-left">'+title+'</div><div id="price-panel" class="price-range">')).toThrow(/多价格/);
});

it("摩动核要求分类和品番一致，藏玩阁区分拼装机娘和成品机娘",()=>{
  const md='<a href="/MNP/91.html"><img src="x"><p>MNP-XH07 | 威远式</p>';
  expect(cards("motor","/product.html",md)[0]).toMatchObject({sku:"MNP-XH07",productType:"拼装"});
  expect(cards("motor","/product.html",md.replace("/MNP/","/MNQ/"))).toHaveLength(0);
  const ct='<a href="https://www.cangtoys.com/products/ad1.html" title="赛玛瑙"><img alt="赛玛瑙">';
  expect(cards("cang","/product_pzjn.html",ct)[0].productType).toBe("拼装");
  expect(cards("cang","/product_cpjn.html",ct)[0].productType).toBe("成品");
});
