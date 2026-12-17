import { it, expect } from "vitest";
import sharp from "sharp";
import { palette } from "../../scripts/lib/kit-palette.mjs";
import { reviewPriority } from "../../scripts/lib/player-reviews.mjs";
import { assess } from "../../src/lib/knowledge/knowledge-health";
import { withPalette } from "../../src/lib/knowledge/kit-palette";
const id = "test12345678901";
const k = {
  id,
  name: "机娘 雪地",
  brand: "厂商",
  grade: "other",
  productNo: "AB123",
  productType: "拼装",
  updated: "2",
  search: "",
  text: "",
  scale: "",
  priceJpy: null,
  sourceUrl: "",
};
const cover = {
  identity: k,
  image: id + "-a.webp",
  gallery: [id + "-b.webp"],
  page: "",
  site: "",
};
it("新入库和变更优先，冲突只给人工复核，别名和单图不算多图印证", () => {
  const prior = assess(k, cover, undefined, false, k.updated);
  const fresh = assess(
    { ...k, playerTerms: ["雪地"], visual: "白色" },
    cover,
    undefined,
    false,
    "1",
  );
  expect(fresh.priority).toBeLessThan(prior.priority);
  expect(fresh.aliases).toBe(0);
  expect(fresh.tasks).toContain("补充视觉语义");
  expect(fresh.tasks).toContain("补充图文向量");
  const blocked = assess(
    { ...k, pendingVerification: true },
    cover,
    undefined,
    false,
  );
  expect(blocked.tasks).toEqual(["人工核对版本或制造商"]);
  expect(reviewPriority([blocked])("AB123 素组")).toBe(false);
  expect(reviewPriority([fresh])("AB123 素组")).toBe(true);
});
it("同图不重复计票，换版失效，多图同色仅作线索", () => {
  const index = {
    [cover.image]: ["白色", "红色"],
    [cover.gallery[0]]: ["红色"],
  };
  const r = withPalette(k, cover, index);
  expect(r.palette).toContain("红色 2/2");
  expect(r.palette).not.toContain("白色");
  expect(assess(r, cover, undefined, false).semantic).toBe(0);
  expect(
    withPalette(k, { ...cover, gallery: [cover.image] }, index).palette,
  ).toBeUndefined();
  expect(
    withPalette({ ...k, productNo: "AB123S" }, cover, index),
  ).not.toHaveProperty("palette");
});
it("纯色背景扣除后只保留显著主体色", async () => {
  const png = await sharp({
    create: { width: 64, height: 64, channels: 3, background: "white" },
  })
    .composite([
      {
        input: {
          create: { width: 32, height: 32, channels: 3, background: "red" },
        },
      },
    ])
    .png()
    .toBuffer();
  expect(await palette(png)).toEqual(["红色"]);
});
