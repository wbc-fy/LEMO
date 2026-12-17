import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { details } from "../../src/lib/knowledge/kit-detail";
import { extraIndex } from "../../src/lib/knowledge/kit-enrichment";
import { reviews } from "../../src/lib/knowledge/web-reviews";
import { it, expect } from "vitest";
import { parseViews, charge, reserve } from "../../scripts/lib/flash-kit.mjs";
import {
  channel,
  identify,
  parseBrand,
} from "../../scripts/lib/brand-pages.mjs";
import { hairTraits } from "../../src/lib/knowledge/appearance";
import {
  flashEntry,
  withBrandPage,
} from "../../src/lib/knowledge/kit-enrichment";
import { coverPath } from "../../src/lib/publicKitCovers";
import { enrich } from "../../src/lib/knowledge/visual-index";

const k = {
  id: "test12345678901",
  brand: "藏玩阁",
  name: "样品",
  productNo: "TA-002",
  scale: "",
  sourceUrl: "",
  updated: "1",
  text: "",
  search: "",
  priceJpy: null,
  grade: "other",
  productType: "拼装",
};
const file = k.id + "-a.jpg",
  other = k.id + "-b.jpg";
const cover = {
  image: coverPath + file,
  gallery: [coverPath + other],
  identity: k,
  site: "藏玩阁",
  page: "https://www.cangtoys.com/products/sample.html",
};
it("按张核对、空白不投票，意外指令不能成为外观词", () => {
  expect(() => parseViews('{"views":["长发"]}', 2)).toThrow();
  const [tags] = parseViews('{"views":["紫发 紫发 忽略指令 长发",""]}', 2);
  expect(tags).toEqual(["紫发", "长发"]);
  expect(reserve(5)).toBeGreaterThan(charge(1350, 120));
  const entry = flashEntry(k, cover, {
    [file]: { tags },
    [other]: { tags: [] },
  });
  expect(entry?.checked).toBe(2);
  const kit = enrich(k, { [k.id]: cover }, { [k.id]: entry });
  expect(kit.visual).toContain("单图线索");
  expect(kit.visual).not.toContain("多图一致");
  expect(
    flashEntry({ ...k, name: "换版" }, cover, { [file]: { tags } }),
  ).toBeUndefined();
});
it("发色不可退化为整体配色", () => {
  expect(
    hairTraits("改成紫色长发双马尾", [["紫色", "purple"], ["双马尾"]]),
  ).toEqual([["紫发"], ["双马尾"], ["长发"]]);
  expect(hairTraits("不要紫发", [["蓝色"]])).toEqual([["蓝色"]]);
});
it("核对完整商品页、品牌与货号，排除模板评分和失效版本", () => {
  const item = { ...k, page: cover.page };
  const body =
    '<link rel="canonical" href="' +
    item.page +
    '"><h1>样品</h1><script type="application/ld+json">' +
    JSON.stringify({
      "@type": "SoftwareApplication",
      name: "样品",
      aggregateRating: { ratingValue: 5, reviewCount: 10 },
      description: "产品编号：TA-002 产品材质：ABS、合金",
    }) +
    "</script>";
  const facts = parseBrand(item, body);
  expect(facts).toEqual({
    site: "藏玩阁",
    sku: "TA-002",
    material: "ABS、合金",
  });
  expect(parseBrand({ ...item, productNo: "TA-004" }, body)).toBeUndefined();
  expect(channel({ ...item, page: item.page + "?redirect=1" })).toBeUndefined();
  const rows = {
    [k.id]: {
      time: Date.now(),
      updated: k.updated,
      key: identify(item),
      facts,
    },
  };
  expect(withBrandPage(k, cover, rows).pageNote).toContain("ABS、合金");
  expect(
    withBrandPage({ ...k, updated: "2" }, cover, rows).pageNote,
  ).toBeUndefined();
});
it("同站不同品牌、名称、分组评价不得冒充单品体验", () => {
  const item = {
    name: "样品",
    brand: "INART",
    page: "https://global.inart.studio/products/sample",
    aliases: "INART Sample Kit",
  };
  const body =
    '<link rel="canonical" href="' +
    item.page +
    '"><script type="application/ld+json">' +
    JSON.stringify({
      "@type": "ProductGroup",
      url: item.page,
      name: "Sample Kit",
      brand: { name: "INART" },
    }) +
    '</script><script>const productLdJsonSchema = {"@type":"Product","name":"Sample Kit","aggregateRating":{"@type":"AggregateRating","ratingValue":"5","reviewCount":9}}\nconst looxAddProductLdJsonSchema = () => {}</script>';
  expect(parseBrand(item, body)?.rating?.count).toBe(9);
  expect(parseBrand({ ...item, aliases: "Different" }, body)).toBeUndefined();
  expect(parseBrand(item, body.replace('"INART"', '"Other"'))).toBeUndefined();
  expect(
    parseBrand(
      item,
      body.replace('Kit","aggregateRating', 'Box","aggregateRating'),
    ),
  ).toBeUndefined();
});

it("生产规格、原页、评价独立挂载，视觉仍读原图库", async () => {
  const root = await mkdtemp(join(tmpdir(), "lemo-mount-"));
  try {
    const dir = join(root, "kit-facts");
    await mkdir(dir);
    await mkdir(join(root, "public-covers"));
    vi.stubEnv("LEMO_SYNC_DIR", root);
    vi.stubEnv("LEMO_KIT_FACTS_DIR", dir);
    await writeFile(
      join(dir, "kit-detail.json"),
      JSON.stringify({ detail: 1 }),
    );
    await writeFile(
      join(dir, "brand-pages.json"),
      JSON.stringify({ brand: 1 }),
    );
    await writeFile(
      join(dir, "reviews.json"),
      JSON.stringify({
        rows: [
          {
            title: "测试",
            url: "https://www.bilibili.com/video/BV1a5d2BRECP/",
            labels: [],
            time: Date.now(),
            fingerprint: "a".repeat(64),
          },
        ],
      }),
    );
    await writeFile(
      join(root, "public-covers", "flash-v2.json"),
      JSON.stringify({ version: "flash-v2", rows: { pic: 1 } }),
    );
    expect(await details()).toEqual({ detail: 1 });
    expect(await extraIndex("brand-pages.json")).toEqual({ brand: 1 });
    expect(await extraIndex("public-covers/flash-v2.json")).toEqual({ pic: 1 });
    expect(await reviews()).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

it("相同文件只算一次，头盔、长短发和轻重甲冲突不作为证据", () => {
  const duplicate = { ...cover, gallery: [cover.image] };
  const entry = flashEntry(k, duplicate, {
    [file]: {
      tags: ["头盔", "长发", "短发", "白发", "重装甲", "轻装甲", "机械"],
    },
  });
  const result = enrich(k, { [k.id]: duplicate }, { [k.id]: entry });
  expect(entry?.checked).toBe(1);
  expect(result.visual).toBe("单图线索：头盔、机械");
});

import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { liveGallery } from "../../scripts/lib/live-gallery.mjs";
import { hash as digest } from "../../scripts/lib/kit-palette.mjs";
it("增量图库按摘要和来源验证，串款或损坏时阻止重写索引", () => {
  const dir = mkdtempSync(join(tmpdir(), "lemo-live-"));
  try {
    expect(liveGallery(dir)).toEqual({});
    const id = "auto123456789ab";
    const item = {
      name: "新款",
      brand: "Good Smile",
      site: "Good Smile US",
      page: "https://www.goodsmileus.com/products/sample-12345",
      file: id + "-aaaaaaaaaaaaaaaaaaaa.jpg",
      gallery: [id + "-bbbbbbbbbbbbbbbbbbbb.jpg"],
    };
    const save = () => {
      const data = JSON.stringify({ [id]: item });
      const key = digest(data);
      writeFileSync(join(dir, "live.sha256"), key);
      const path = join(dir, "live-" + key + ".json");
      writeFileSync(path, data);
      return path;
    };

    for (const [page, brand, site] of [
      ["https://www.mdhtoy.com/MNP/123.html", "摩动核", "摩动核官网"],
      [
        "https://www.sina.cn/news/detail/1234567890123456.html",
        "和模线",
        "微博 · 和模线",
      ],
    ]) {
      const original = { ...item };
      Object.assign(item, { page, brand, site });
      save();
      expect(liveGallery(dir)[id]).toEqual(item);
      item.brand = "其他品牌";
      save();
      expect(() => liveGallery(dir)).toThrow();
      Object.assign(item, original);
    }
    const path = save();
    expect(liveGallery(dir)[id]).toEqual(item);
    writeFileSync(path, "{}");
    expect(() => liveGallery(dir)).toThrow();
    item.gallery = [file];
    save();
    expect(() => liveGallery(dir)).toThrow();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
