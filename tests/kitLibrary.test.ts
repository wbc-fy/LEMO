import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { kitInputSchema } from "../src/lib/formSchemas";
import { mockKits } from "../src/lib/mock/modparts";
import { matchesKit } from "../src/lib/api/modparts/kitSearch";
import { ownedModelSchema, postSchema } from "../src/lib/schemas";

const products = mockKits.filter(kit => kit.productNo);
const query = { grade: "", brand: "", scale: "" };

it("六个版本的条码、商品身份、来源与迁移一致", () => {
  const migration = readFileSync("backend/pb_migrations/1799100000_kit_library.js","utf8");
  const seed = JSON.parse(migration.split("const products = ")[1].split(";")[0]);
  expect(products).toEqual(seed);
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