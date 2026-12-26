import { it, expect } from "vitest";
import { catalogSource, manufacturer, sources } from "../src/lib/catalogRegistry.mjs";
import { candidate, indexCatalog, validPhoto } from "../scripts/lib/catalog-index.mjs";
import { rowId, shortlist } from "../scripts/lib/catalog-prepare.mjs";
import { catalogBrands, collectedSchema, modelBrands } from "../src/lib/modelSync";
import { kitLines } from "../src/lib/kitLines";

const url="https://cdn.shopify.com/s/files/1/"+sources.toy[1]+"/files/";
const sample={v:"Hasbro",h:"demo",t:"Transformers Studio Series 86",type:"Action Figure",
  variants:["Default Title"],body:"Height: 16cm. ABS. 1/2 inch.",imgs:[[url+"a.jpg",950,800],[url+"b.jpg",700,1200]]};

it("统一厂商别称，前台仅列已收录的品牌",()=>{
  expect(manufacturer("HASBRO")).toBe("孩之宝");
  expect(manufacturer("Unlisted")).toBeUndefined();
  expect(new Set(modelBrands).size).toBe(modelBrands.length);
  expect(modelBrands.length).toBeGreaterThanOrEqual(120);
  expect(catalogBrands.length).toBeGreaterThan(107);
  expect(kitLines({brand:"孩之宝",name:sample.t})).toEqual(["Studio Series"]);
});

it("小数、日期和尺寸分数不能生成比例",()=>{
  const row=candidate("toy",sample)!;
  expect(row.info).toEqual({size:"高约 16cm",material:"ABS"});
  expect(candidate("toy",{...sample,body:"1/12 scale, ABS"})?.info.scale).toBe("1/12");
  expect(candidate("toy",{...sample,body:"2025/1/15"})?.info.scale).toBeUndefined();
  expect(candidate("toy",{...sample,t:"1/10 and 1/8 figure"})?.issue).toBe("存在多种比例");
});

it("版本冲突、缺图、未知厂商不进入下载队列，重复目录只留一份",()=>{
  const rows=indexCatalog([["toy",[sample,sample,{...sample,h:"other",t:"Variant",variants:["Red","Blue"]},
    {...sample,v:"Unknown"},{...sample,h:"bad",t:"Small",imgs:[sample.imgs[0]]}]]]);
  expect(rows).toHaveLength(3);
  expect(shortlist(rows,new Set()).flat()).toHaveLength(1);
  expect(shortlist(rows,new Set(["孩之宝"]))).toHaveLength(0);
});

it("只允许登记的商品页与对应商铺的图片，快照不存站外图",()=>{
  const row=candidate("toy",sample)!;
  const kit={id:rowId(row),brand:row.brand,sourceUrl:row.page,name:row.name,grade:"other",productType:"成品"};
  expect(collectedSchema.safeParse({kit}).success).toBe(true);
  expect(collectedSchema.safeParse({kit,image:url+"a.jpg"}).success).toBe(false);
  expect(catalogSource(row.page+"/../admin")).toBeUndefined();
  expect(catalogSource(row.page.replace(".com/",".com.evil/"))).toBeUndefined();
  expect(validPhoto("good",url+"a.jpg")).toBe(false);
  expect(validPhoto("toy",url+"../a.jpg")).toBe(false);
});
it("MODEROID 保持拼装分类，仅接受品牌站对应产品线的详情",()=>{
  const kit={id:"auto01234567890",brand:"Good Smile",grade:"other",productType:"拼装",
    name:"MODEROID Demo",sourceUrl:"https://www.goodsmileus.com/products/moderoid-demo"};
  expect(collectedSchema.safeParse({kit}).success).toBe(true);
  expect(kitLines({...kit,grade:"other",productType:"拼装"})).toEqual(["MODEROID"]);
  expect(collectedSchema.safeParse({kit:{...kit,sourceUrl:kit.sourceUrl.replace("moderoid","nendoroid")}}).success).toBe(false);
  expect(collectedSchema.safeParse({kit,image:url+"a.jpg"}).success).toBe(false);
});

it("补充目录限制来源、厂商和等级，不能透传第三方图片或用店铺 SKU 作厂商品番",()=>{
  const kit={id:"auto01234567890",brand:"万代",name:"RG 1/144 Demo",grade:"RG",scale:"1/144",
    productType:"拼装",sourceUrl:"https://g2bgundamstore.com/products/demo"};
  expect(collectedSchema.safeParse({kit}).success).toBe(true);
  for(const changed of [{grade:"HG"},{productNo:"1234567"},{brand:"寿屋"},{productType:"成品"},{scale:undefined},{scale:"1/100"}])
    expect(collectedSchema.safeParse({kit:{...kit,...changed}}).success).toBe(false);
  const cn={...kit,grade:"other",brand:"酋长大陆",sourceUrl:"https://www.gunplastyle.com/products/demo"};
  expect(collectedSchema.safeParse({kit:cn}).success).toBe(true);
  expect(collectedSchema.safeParse({kit:cn,image:url+"a.jpg"}).success).toBe(false);
  const koto={...cn,brand:"寿屋",sourceUrl:"https://kotobukiya-us.com/products/190526059221"};
  expect(collectedSchema.safeParse({kit:koto}).success).toBe(true);
  const image="https://kotobukiya-us.com/cdn/shop/files/demo.jpg?v=123&width=400";
  expect(collectedSchema.safeParse({kit:koto,image}).success).toBe(true);
});

it("日文目录的定金和尾款不算版本，明确配色和未知选项仍分开复核",()=>{
  const issue=(variants:string[])=>candidate("toy",{...sample,variants})?.issue;
  expect(issue(["予約金","全額(未定）"])).toBe("");
  expect(issue(["全額","残金（予約金支払い済の方専用）","予約金"])).toBe("");
  expect(issue(["残金（予約金支払い後限定）","全額（予約期間限定）"])).toBe("");
  expect(issue(["全額（赤）","全額（白）"])).toBe("版本待拆分");
  expect(issue(["Deposit | Standard","Full Payment | Deluxe"])).toBe("版本待拆分");
});
