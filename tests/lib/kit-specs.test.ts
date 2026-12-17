import { parseDetail, signature } from "../../scripts/lib/kit-detail.mjs";
import { resolveSpecs } from "../../src/lib/knowledge/kit-detail";
import { hasOfficial } from "../../src/lib/knowledge/official-model";
import { it, expect } from "vitest";
import {
  heightMm,
  kitSpecs,
  checkedJan,
} from "../../src/lib/knowledge/kit-specs";
import { lookMatches } from "../../src/lib/knowledge/appearance";
import { withSpecs } from "../../src/lib/knowledge/visual-index";
import { localizeKitCitation } from "../../src/lib/knowledge/kit-thumbnails";
import { hash } from "../../src/lib/knowledge/public-index";
const id = "test12345678901";
const identity = { name: "机娘 [雪地版]", brand: "厂商", productNo: "AB123" };
const kit = {
  ...identity,
  id,
  productType: "拼装",
  priceJpy: null,
  grade: "other",
  sourceUrl: "",
  updated: "1",
  scale: "",
  search: "机娘",
  text: "厂商 · 机娘",
};
const source = {
  identity,
  image: "",
  page: "https://example.com",
  site: "USA Gundam Store",
  info: {
    scale: "1/12",
    size: "高约 14.5cm",
    material: "ABS、PVC",
    price: "1,200 日元（含税）",
    contents: "含底座",
  },
};
it("已审核的同版规格进入尺寸筛选和证据，页面零售价不进入预算", () => {
  const k = withSpecs(kit, { [id]: source });
  expect(k.scale).toBe("1/12");
  expect(k.search).toContain("abs");
  expect(k.priceJpy).toBeNull();
  const input = { kind: "机娘" as const, traits: [], scale: "1/12" };
  expect(
    lookMatches([k], undefined, { ...input, maxHeightMm: 145 }),
  ).toHaveLength(1);
  expect(
    lookMatches([k], undefined, { ...input, maxHeightMm: 144 }),
  ).toHaveLength(0);
  const c = localizeKitCitation({
    sourceId: "kits/" + id,
    href: "/kits/" + id,
    section: "模型档案",
    title: k.name,
    marker: "S1",
    excerpt: k.text,
  });
  expect(c.excerpt).toContain("规格出处 USA Gundam Store");
  expect(c.excerpt).toContain("含底座");
});
it("身份、比例、拼装成品冲突与撤下均不补规格", () => {
  for (const change of [
    { name: "机娘" },
    { productNo: "AB123a" },
    { brand: "其他" },
    { scale: "1/6" },
    { identityHash: hash("别款") },
  ]) {
    expect(kitSpecs({ ...kit, ...change }, source).fields).toBeUndefined();
  }
  expect(kitSpecs(kit, { ...source, info: { finish: "涂装成品" } }).issue).toBe(
    "参数冲突",
  );
  expect(withSpecs(kit, {})).toBe(kit);
});
it("尺寸只采用有指向的单体高度，来源和条码同时校验", () => {
  expect(heightMm("160 mm 高")).toBe(160);
  expect(heightMm("全高约 16 厘米")).toBe(160);
  for (const s of [
    "体长约 100 mm",
    "包装高 40 cm",
    "高 120mm、配件高 22mm",
    "180mm",
  ])
    expect(heightMm(s)).toBeUndefined();
  expect(checkedJan("4543112480835", "https://www.amiami.jp/detail")).toContain(
    "4543112480835",
  );
  expect(checkedJan("4543112480831", "https://www.amiami.jp/detail")).toBe("");
  expect(checkedJan("4543112480835", "javascript:x")).toBe("");
});

it("万代商品页必须对应同版条码和品牌", () => {
  const url =
    "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=15&prd_id=4549660048831000";
  const model = { ...kit, brand: "万代", sourceUrl: url, jan: "4549660048831" };
  expect(hasOfficial(model)).toBe(true);
  expect(hasOfficial({ ...model, jan: "4543112480835" })).toBe(false);
  expect(hasOfficial({ ...model, jan: undefined })).toBe(false);
  expect(hasOfficial({ ...model, brand: "其他" })).toBe(false);
});

it("补采按规范页、制造商和版本核对。过期数据、换版和错厂牌不能充当规格", () => {
  const k = {
    ...kit,
    name: "BLUES",
    brand: "寿屋",
    productNo: "",
    sourceUrl: "https://kotobukiya-us.com/products/190526081024",
  };
  const html =
    '<link rel="canonical" href="' +
    k.sourceUrl +
    '"><h1 class="product-title h5">BLUES</h1>' +
    Object.entries({
      Manufacturer: "KOTOBUKIYA",
      Size: "130mm tall",
      Material: "PS・ABS",
      SKU: "KP472X",
      Scale: "1/10",
    })
      .map(
        ([field, v]) =>
          '<dt class="product-specifications__term">' +
          field +
          "</dt><dd>" +
          v +
          "</dd>",
      )
      .join("");
  const key = signature(k);
  const v = { key, time: Date.now(), ...parseDetail(k, html) };
  const checked = { ...k, detailKey: key };
  expect(resolveSpecs(checked, {}, { [id]: v }).fields).toMatchObject({
    size: "高约 130 mm",
    scale: "1/10",
    sku: "KP472X",
    material: "PS、ABS",
  });
  expect(
    resolveSpecs(checked, {}, { [id]: { ...v, time: 1 } }).fields,
  ).toBeUndefined();
  expect(
    resolveSpecs(
      { ...checked, detailKey: signature({ ...k, updated: "2" }) },
      {},
      { [id]: v },
    ).fields,
  ).toBeUndefined();
  expect(parseDetail(k, html.replace("BLUES", "BLUES RED")).issue).toBeTruthy();
  expect(
    parseDetail(k, html.replace("190526081024", "190526081023")).issue,
  ).toBeTruthy();
  const mismatch = {
    key,
    time: Date.now(),
    ...parseDetail(k, html.replace("KOTOBUKIYA", "Takara Tomy")),
  };
  const retail = {
    ...source,
    identity: k,
    info: { sku: "KP472X", series: "拼装系列" },
  };
  const combined = resolveSpecs(checked, { [id]: retail }, { [id]: v });
  expect(combined.summary).toMatch(
    /USA Gundam Store.*拼装系列.*规格出处 寿屋美国商品页.*130 mm/,
  );
  expect(combined.fields?.size).toBe("高约 130 mm");
  for (const other of [{ size: "高约 16cm" }, { sku: "KP472" }]) {
    expect(
      resolveSpecs(checked, { [id]: { ...retail, info: other } }, { [id]: v })
        .issue,
    ).toBe("规格待核");
  }
  const pending = withSpecs(checked, {}, { [id]: mismatch });
  expect(pending.pendingVerification).toBe(true);
  expect(
    lookMatches([pending], undefined, { kind: "其他", traits: [] }),
  ).toHaveLength(0);
});
