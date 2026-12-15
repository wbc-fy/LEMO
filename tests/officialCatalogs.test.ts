import { expect, it } from "vitest";
import { bandaiCover, catalogs, catalogCards, officialProduct } from "../scripts/lib/official-catalogs.mjs";
import { collectedSchema, modelBrands } from "../src/lib/modelSync";
import { kitInputSchema } from "../src/lib/formSchemas";
import { duplicate } from "../scripts/lib/model-sources.mjs";

it("万代以说明书详情核实品番，不从封面文件名推断条码",()=>{
  const image="https://bandai-hobby.net/images/1234567.jpg";
  const html='<title>バンダイプラモデルWEB取説</title><div class="bl_result_item"><a href="/menus/detail/12"><img src="'+image+'"><div class="bl_result_name">ＨＧ 1/144 ガンダム<span class="bl_result_name_en">HG 1/144 Gundam</span></div>';
  const feed=catalogs[0];
  const [card]=catalogCards(feed,html);
  const detail='<img src="'+image+'" alt="HG 1/144 ガンダム"><dt>品番 <span class="bl_detail_box_title_en"></span></dt><dd class="bl_detail_box_txt">1234567</dd>';
  const {kit}=officialProduct(feed,card,detail)!;
  expect(kit).toMatchObject({brand:"万代",productNo:"1234567",grade:"HG",scale:"1/144"});
  expect(kit).not.toHaveProperty("jan");
  const photo="https://bandai-a.akamaihd.net/bc/img/model/b/1234_1.jpg";
  const cardHtml='<div class="m_cardA"><a href="/products/search/detail.php?prd_id=123&grp_id=5325"></a><img src="'+photo+'" alt="HG 1/144 ガンダム"></div>';
  const row={kit,image};
  const preview=bandaiCover(row,cardHtml);
  expect(preview.image).toBe(photo);
  expect(preview.kit.sourceUrl).toBe(kit.sourceUrl);
  expect(preview.imagePage).toContain("www.bandaispirits.co.jp");
  expect(()=>bandaiCover(row,cardHtml+cardHtml)).toThrow();
  expect(()=>bandaiCover(row,cardHtml.replace("ガンダム","ガンダム限定版"))).toThrow();
  expect(()=>bandaiCover(row,cardHtml.replace("bandai-a.akamaihd.net","rfx.hpoi.net"))).toThrow();
  const old=image.replace("1234567.jpg","12.jpg");
  expect(officialProduct(feed,{...card,image:old},detail.replace(image,old))?.kit.productNo).toBe("1234567");
  expect(()=>officialProduct(feed,{...card,name:"HG 1/144 別商品"},detail)).toThrow();
  expect(duplicate(kit,[{brand:"万代",name:"中文名称",productNo:"1234567"}])).toBeTruthy();
  expect(()=>officialProduct(feed,card,detail.replace(">1234567<",">1234568<"))).toThrow();
  expect(()=>officialProduct(feed,{...card,name:"HG 1/144 パーツ"},detail)).toThrow();
});

it("寿屋第二页保留完整名称、区分分类，跳过导航商品和外部图床",()=>{
  const feed=catalogs[1];
  const html='<title>Model Kits &ndash; Page 2 &ndash; KOTOBUKIYA US ONLINE</title><product-card class="card"><a href="/collections/main-plastic-models/products/123" aria-label="ABC &amp; DEF"><img src="//kotobukiya-us.com/cdn/shop/files/test.jpg?v=1&width=460"></a></product-card>';
  const [card]=catalogCards(feed,html);
  const {kit,image}=officialProduct(feed,card)!;
  const {id,...fields}=kit;
  expect(kitInputSchema.parse(fields)).toMatchObject({name:"ABC & DEF",productType:"拼装",brand:"寿屋"});
  expect(id).toHaveLength(15);
  expect(()=>catalogCards(catalogs[2],html)).toThrow();
  expect(()=>catalogCards(feed,html.replace("product-card","nav"))).toThrow();
  expect(()=>officialProduct(feed,{...card,name:"Face Parts"})).toThrow();
  expect(collectedSchema.safeParse({kit,image:image!.replace("kotobukiya-us.com","rfx.hpoi.net")}).success).toBe(false);
});

it("藏玩阁分类和缩略图名称需匹配，同一商品可重复运行",()=>{
  const feed=catalogs[5];
  const html='<title>成品机娘-藏玩阁</title><a href="https://www.cangtoys.com/products/t1.html" title="测试"><img alt="测试" src="https://www.cangtoys.com/resource/images/aa_12.png"></a>';
  const [card]=catalogCards(feed,html);
  const {kit}=officialProduct(feed,card)!;
  expect(kit.productType).toBe("成品");
  expect(duplicate(officialProduct(feed,card)!.kit,[kit])).toEqual(kit);
  expect(()=>catalogCards(feed,html.replace('alt="测试"','alt="另一版本"'))).toThrow();
  expect(new Set(modelBrands).size).toBe(modelBrands.length);
});
