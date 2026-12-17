import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { kitInputSchema } from "../src/lib/formSchemas";
import { collectedSchema, modelBrands } from "../src/lib/modelSync";
import { reviewedEditions } from "../src/lib/reviewedEditions.mjs";
import { kitLines } from "../src/lib/kitLines";

function facts(file: string) {
  const script = readFileSync("scripts/ops/kit-import/" + file, "utf8");
  return JSON.parse(script.split("const products = ")[1].split("\n  ];")[0] + "]") as Array<{
    id: string; brand: string; name: string; sourceUrl: string; productType: string; grade: string;
  }>;
}

const waves = [
  ["1800006200_assembled.js", "拼装", 55],
  ["1800006300_finished.js", "成品", 99],
  ["1800006400_assembled.js", "拼装", 74],
  ["1800006500_finished.js", "成品", 114],
  ["1800006600_assembled.js", "拼装", 125],
  ["1800006700_finished.js", "成品", 213],
  ["1800006800_assembled.js", "拼装", 178],
  ["1800006900_finished.js", "成品", 230],
  ["1800007000_assembled.js", "拼装", 133],
  ["1800007100_finished.js", "成品", 221],
  ["1800007200_assembled.js", "拼装", 128],
  ["1800007300_finished.js", "成品", 359],
  ["1800007400_assembled.js", "拼装", 39],
  ["1800007500_finished.js", "成品", 327],
  ["1800007600_assembled.js", "拼装", 48],
  ["1800007700_finished.js", "成品", 199],
  ["1800007800_assembled.js", "拼装", 100],
  ["1800007900_finished.js", "成品", 104],
  ["1800008000_assembled.js", "拼装", 14],
  ["1800008100_finished.js", "成品", 29],
  ["1800008200_assembled.js", "拼装", 9],
  ["1800008300_finished.js", "成品", 57],
  ["1800008400_assembled.js", "拼装", 8],
  ["1800008500_finished.js", "成品", 13],
  ["1800008600_joytoy.js", "成品", 29],
  ["1800008700_finished.js", "成品", 33],
  ["1800008800_joytoy.js", "成品", 21],
  ["1800008900_assembled.js", "拼装", 18],
  ["1800009000_joytoy.js", "成品", 28],
  ["1800009100_finished.js", "成品", 60],
  ["1800009200_joytoy.js", "成品", 12],
  ["1800009300_finished.js", "成品", 90],
  ["1800009400_funko.js", "成品", 67],
  ["1800009500_finished.js", "成品", 59],
  ["1800009600_assembled.js", "拼装", 45],
  ["1800009700_finished.js", "成品", 27],
  ["1800009800_jiulian.js", "拼装", 1],
  ["1800009900_vermin.js", "成品", 1],
  ["1800010000_assembled.js", "拼装", 46],
  ["1800010100_finished.js", "成品", 23],
  ["1800010400_assembled.js", "拼装", 37],
  ["1800010500_finished.js", "成品", 13],
  ["1800010700_assembled.js", "拼装", 89],
  ["1800010800_finished.js", "成品", 11],
  ["1800011000_assembled.js", "拼装", 71],
  ["1800011100_finished.js", "成品", 5],
  ["1800011300_assembled.js", "拼装", 8],
  ["1800011400_finished.js", "成品", 4],
] as const;
const batches = waves.map(([file, type, count]) => ({file, type, count, rows: facts(file)}));
const added = batches.flatMap(batch => batch.rows);

it.each(batches)("$file 只导入指定数量的$type", ({ rows, count, type, file }) => {
  // 从玖莲批次起，不允许新增正式型号只落在兜底分类里。
  if (Number(file.slice(0,10)) >= 1800009800) {
    for (const kit of rows) expect(kitLines(collectedSchema.parse({kit}).kit),kit.name).not.toContain("其他系列");
  }
  expect(rows).toHaveLength(count);
  expect(rows.every(row => row.productType === type)).toBe(true);
});

it("分批导入只包含型号事实，且不会重复上一批的编号或来源", () => {
  const all = [...facts("1800006100_catalog_facts.js"), ...added];
  for (const k of ["id", "sourceUrl", "name"] as const) {
    expect(new Set(all.map(row => row[k])).size).toBe(all.length);
  }
  for (const kit of added) {
    const {id, ...fields} = kit;
    expect(id).toMatch(/^auto[a-f0-9]{11}$/);
    expect(kitInputSchema.parse(fields)).toEqual(fields);
    expect(collectedSchema.parse({kit}).kit).toEqual(kit);
    expect([...modelBrands]).toContain(kit.brand);
  }
});

it("经销商核对记录逐款绑定来源、版本与等级，不接受外站图片", () => {
  for (const id of Object.keys(reviewedEditions)) {
    const kit = added.find(row => row.id === id)!;
    expect(kit).toBeDefined();
    for (const change of [{name:"其他版本"}, {brand:"寿屋测试"}, {scale:"1/999"},
      {grade:kit.grade === "PG" ? "HG" : "PG"}, {sourceUrl:kit.sourceUrl + "-other"}, {productNo:"1234567"},
      {productType:kit.productType === "成品" ? "拼装" : "成品"}]) {
      expect(collectedSchema.safeParse({kit:{...kit,...change}}).success).toBe(false);
    }
    expect(collectedSchema.safeParse({kit, imagePage:"https://example.org/page"}).success).toBe(false);
    expect(collectedSchema.safeParse({kit, image:"https://example.org/example.jpg"}).success).toBe(false);
  }
});

it("产品线匹配保留厂商区别", () => {
  for (const [brand, name, line] of [
    ["万代","S.H.Figuarts 比克","S.H.Figuarts"], ["万代","一番赏 孙悟空","一番赏"],
    ["寿屋","HMM 1/72 RZ-041","HMM"], ["Good Smile","G.S. Collection 初音未来","G.S. Collection"],
    ["寿屋","FRAME ARTIST 初音未来","FRAME ARTIST"]
  ]) expect(kitLines({brand,name,grade:"other"})).toContain(line);
});
