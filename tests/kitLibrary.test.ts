import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { kitInputSchema } from "../src/lib/formSchemas";
import { mockKits } from "../src/lib/mock/modparts";
import { matchesKit } from "../src/lib/api/kits/search";
import { kitSchema, ownedModelSchema, postSchema } from "../src/lib/schemas";

const products = mockKits.filter(kit => kit.brand === "万代");
const query = { grade: "", brand: "", scale: "" };

it("六个版本的条码、商品身份、来源与迁移一致", () => {
  const migration = readFileSync("backend/pb_migrations/1799100000_kit_library.js","utf8");
  const seed = JSON.parse(migration.split("const products = ")[1].split(";")[0]);
  expect(products).toEqual(seed.map((row: object) => ({ ...row, productType:"拼装" })));
  expect(new Set(products.map(row => row.productNo)).size).toBe(6);
  for (const { id, ...row } of products) {
    expect(id).toHaveLength(15);
    expect(kitInputSchema.parse(row).jan).toBe(row.jan);
    expect(row.manualUrl).toContain("manual.bandai-hobby.net/");
    expect(row.sourceUrl).toContain("www.bandaispirits.co.jp/");
  }
});
it("条码仅命中一个商品版本，机体编号命中三个版本", () => {
  const find = (keyword: string) => products.filter(k => matchesKit(k, { ...query, keyword }));
  expect(find("4549660048831").map(row => row.grade)).toEqual(["MG"]);
  expect(find("ZGMF-X10A")).toHaveLength(3);
  expect(find("强自")).toHaveLength(3);
});
it("无效日期、条码和非 HTTPS 来源拒绝导入，旧行无需关联", () => {
  for (const invalid of [{ jan:"4549660048832" }, { releaseDate:"2025-02-30" }, { sourceUrl:"javascript:void(0)" }]) {
    expect(kitInputSchema.safeParse({name:"型号", ...invalid}).success).toBe(false);
  }
  for (const field of [ownedModelSchema.shape.kitId,postSchema.shape.kitId]) {
    expect(field.parse("")).toBeUndefined();
    expect(field.parse(products[0].id)).toBe(products[0].id);
  }
});
import { purchase } from "../src/lib/kitProduct";

it("国产资料保留迁移身份，暂缺来源也可按形态和条码筛选", () => {
  const migration = readFileSync("backend/pb_migrations/1799200000_domestic_models.js","utf8");
  const rows = mockKits.filter(k => k.id.startsWith("cnmodel"));
  const seed = JSON.parse(migration.split("const domestic = ")[1].split(";")[0]) as typeof rows;
  expect(rows).toEqual(seed.map((kit, i) => kit.sourceUrl?.includes("www.hpoi.net/")
    ? {...kit, sourceUrl: rows[i].sourceUrl} : kit));
  expect(rows.filter(k => !k.sourceUrl).map(k => k.id)).toEqual([
    "cnmodel00000011","cnmodel00000012","cnmodel00000014",
    "cnmodel00000017","cnmodel00000018","cnmodel00000020",
  ]);
  expect(new Set(rows.map(k => k.id)).size).toBe(40);
  expect(rows.filter(k => matchesKit(k,{...query,keyword:"",productType:"成品"}))).toHaveLength(13);
  for (const { id,...row } of rows) {
    expect(id).toHaveLength(15);
    expect(kitInputSchema.parse(row).sourceUrl).toBe(row.sourceUrl);
    if (row.jan) expect(rows.filter(k => matchesKit(k,{...query, keyword:row.jan!}))).toHaveLength(1);
  }
});

it("拼多多只接受数字商品 ID，扫码支持再版码并排除正文中的数字", () => {
  const kit = { ...products[0], extraBarcodes:"6976038440290" };
  expect(matchesKit(kit,{...query,keyword:"6976038440290"})).toBe(true);
  expect(matchesKit({...kit,name:"6976038440412"},{...query,keyword:"6976038440412"})).toBe(false);
  expect(kitInputSchema.safeParse({name:"甲",jan:kit.jan,extraBarcodes:kit.jan}).success).toBe(false);
  expect(purchase({...kit,pddGoodsId:"123"}).href).toBe("https://mobile.yangkeduo.com/goods.html?goods_id=123");
  expect(purchase({...kit,pddGoodsId:"123&bad"}).direct).toBe(false);
  expect(new URL(purchase(kit).href).searchParams.get("search_key")).toContain(kit.name);
});

import { kitArtSource } from "../src/lib/kitArt";

it("自动图源只采用对应版本的厂商页面，资料站不能补图", () => {
  const rows = mockKits.filter(k => k.sourceUrl);
  expect(rows).toHaveLength(40);
  const links = rows.map(kitArtSource).filter(l => l !== undefined);
  expect(links).toHaveLength(34);
  expect(new Set(links.map(l => l.href)).size).toBe(34);
  expect(links.every(l => l.official && ["www.mdhtoy.com","www.bandaispirits.co.jp","www.bilibili.com","www.sina.cn"].includes(new URL(l.href).host))).toBe(true);
  expect(kitArtSource(mockKits.find(k => k.name.includes("曜夜黑"))!)).toBeUndefined();
  const motor = (productNo: string) => kitArtSource({ id:"test",name:"白起",brand:"摩动核",productNo });
  expect(motor("MNP-XH01")?.href).toBe("https://www.mdhtoy.com/MNP/87.html");
  expect(motor("MNP-XH01E")?.href).toBe("https://www.mdhtoy.com/MNP/80.html");
  expect(motor("MNQ-XH01")?.href).toBe("https://www.mdhtoy.com/MNQ/20.html");
});

it("已上传图片仅使用单独填写的署名，禁止冒充官方和危险协议", () => {
  const kit = {...products[0],imageUrl:"/internal.jpg"};
  expect(kitArtSource(kit)).toBeUndefined();
  expect(kitArtSource({...products[0],sourceUrl:"https://www.bandaispirits.co.jp.fake.test/products/search/detail.php"})).toBeUndefined();
  expect(kitArtSource({...kit,photoCredit:"摄影师",photoSourceUrl:"javascript:void(0)"})).toEqual({credit:"摄影师",href:"",official:false});
  expect(kitInputSchema.safeParse({name:"测试",photoSourceUrl:"https://example.org/"}).success).toBe(false);
});

it("未分级的商品保留图库署名，未知等级仍拒绝", () => {
  const row = {id:"gallerykit00001",name:"图库测试机甲",grade:"",photoCredit:"乐模测试"};
  expect(kitSchema.parse(row)).toMatchObject({grade:undefined, photoCredit:"乐模测试"});
  expect(kitSchema.safeParse({...row,grade:"错误值"}).success).toBe(false);
});

it("第二批仅发布可验证的资料字段，保持版本编号、名称和来源唯一", () => {
  const source = readFileSync("backend/pb_migrations/1799500000_verified_kit_catalog.js", "utf8");
  const rows = JSON.parse(source.split("const products = ")[1].split("\n  ];")[0] + "]") as {id:string;name:string;sourceUrl:string}[];
  expect(rows).toHaveLength(837);
  for (const field of ["id", "name", "sourceUrl"] as const) {
    expect(new Set(rows.map(row => row[field])).size).toBe(rows.length);
  }
  for (const {id, ...row} of rows) {
    expect(id).toMatch(/^auto[a-f0-9]{11}$/);
    expect(kitInputSchema.parse(row).sourceUrl).toMatch(/^https:\/\//);
    expect(row).not.toHaveProperty("photoSourceUrl");
    expect(row).not.toHaveProperty("photoCredit");
  }
});

it("发布后导入的型号事实通过表单校验，版本唯一且不包含图库文件", () => {
  const script = readFileSync("scripts/ops/kit-import/1800006100_catalog_facts.js", "utf8");
  const rows = JSON.parse(script.split("const products = ")[1].split("\n  ];")[0] + "]") as Array<{
    id: string; name: string; brand: string; sourceUrl: string; productNo?: string;
  }>;
  expect(rows).toHaveLength(610);
  for (const key of ["id", "name", "sourceUrl"] as const) {
    expect(new Set(rows.map(row => row[key])).size).toBe(rows.length);
  }
  const numbered = rows.filter(row => row.productNo);
  expect(new Set(numbered.map(row => row.brand + ":" + row.productNo)).size).toBe(numbered.length);
  for (const {id, ...row} of rows) {
    expect(id).toMatch(/^auto[a-f0-9]{11}$/);
    expect(kitInputSchema.parse(row).sourceUrl).toMatch(/^https:\/\//);
    expect(row).not.toHaveProperty("photoSourceUrl");
    expect(row).not.toHaveProperty("photoCredit");
  }
});
