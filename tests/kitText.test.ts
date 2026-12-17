import { expect, it } from "vitest";
import { hasKitTranslation, kitIntroduction, kitTitle } from "../src/lib/kitText";
import titles from "../src/lib/kitNames.json";

it("保留已有中文名、版本和简介，未知名称不猜译", () => {
  const kit = { id: "k", name: "MG 自由高达 Ver.2.0", englishName: "Freedom", intro: "保留原简介。" };
  expect(kitTitle(kit.name)).toBe(kit.name);
  expect(kitIntroduction(kit)).toBe(kit.intro);
  expect(kitTitle("XYZ 3.0")).toBe("XYZ 3.0");
});

it("译名有中文内容，不合并不同商品，支持译名检索", () => {
  const values = Object.values(titles);
  expect(new Set(values).size).toBe(values.length);
  expect(values.every(name => /[一-龥]/.test(name.replaceAll("版", "")))).toBe(true);
  expect(hasKitTranslation("HG 阿斯塔隆")).toBe(true);
  expect(kitTitle("HG 1/144 ガンダムアシュタロン")).toBe("HG 1/144 阿斯塔隆高达");
});

it("简介根据现有资料补写，缺少规格时不捏造", () => {
  const kit = { id: "k", name: "FT-60 Oceanus", brand: "Fans Toys", productType: "成品", intro: "Original" };
  expect(kitIntroduction(kit)).toBe("「俄刻阿诺斯」是Fans Toys推出的成品模型。");
  expect(kitIntroduction(kit, "海洋", { size: "18厘米" })).toContain("海洋」系列。成品尺寸为18厘米。");
});

it("拼装模型介绍保留比例和造型信息，不重复解释拼装", () => {
  const intro = kitIntroduction({ id: "k", name: "MG 1/100 自由高达", grade: "MG", productType: "拼装", scale: "1/100" });
  expect(intro).toContain("大型翼展");
  expect(intro.match(/1\/100/g)).toHaveLength(1);
});
