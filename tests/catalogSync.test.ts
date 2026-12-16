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