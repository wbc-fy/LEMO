import { describe, expect, it } from "vitest";
import { filterMarket, MARKET_BATCH, marketHref } from "../../src/features/modparts/MarketParts";

describe("改件商品目录", () => {
  const all = filterMarket("", []);
  it("商品编号、标题和缩略图唯一，只有三家平台", () => {
    expect(new Set(all.map(x => x.platform))).toEqual(new Set(["xianyu", "jd", "taobao"]));
    expect(new Set(all.map(x => x.platform + x.id)).size).toBe(all.length);
    expect(new Set(all.map(x => x.image)).size).toBe(all.length);
    expect(new Set(all.map(x => x.title)).size).toBe(all.length);
    for (const x of all) {
      if (x.via) {
        expect(x.platform).toBe("taobao");
        expect(x.via.shop.trim()).toBeTruthy();
        expect(Number(x.price)).toBeGreaterThan(0);
        expect(marketHref(x)).toMatch(/^https:\/\/tao\.hooos\.com\/goods_[\w-]+\.html$/);
      } else {
        expect(x.id).toMatch(/^\d+$/);
      }
      expect(x.image).toMatch(x.platform === "jd"
        ? /^https:\/\/img30\.360buyimg\.com\/n7\/jfs\/t\d+\//
        : /^https:\/\/img\.alicdn\.com\/bao\/uploaded\//);
    }
  });
  it("女神装置支持系列别名、品类和店铺组合搜索", () => {
    expect(all.length).toBeGreaterThanOrEqual(1000);
    const found = filterMarket("女神装置", ["机娘"]);
    expect(found.length).toBeGreaterThan(70);
    expect(filterMarket("女神装置改件", ["机娘"])).toEqual(found);
    expect(filterMarket("Megami Device", ["机娘"])).toEqual(found);
    const decals = filterMarket("淘宝 女神装置 水贴", ["机娘"]);
    expect(decals.length).toBeGreaterThan(20);
    expect(filterMarket("淘宝女神装置水贴", ["机娘"])).toEqual(decals);
    const offer = found.find(x => x.via)!;
    expect(filterMarket(offer.via!.shop, [])).toContain(offer);
    expect(filterMarket(offer.id, [])).toEqual([]);
  });
  it("机娘和机甲都在首屏，品类取并集，关键词取交集", () => {
    const first = all.slice(0, 6).map(x => x.category);
    expect(first).toContain("机娘");
    expect(first).toContain("高达/机甲");
    const girls = filterMarket("", ["机娘"]);
    const mechs = filterMarket("", ["高达/机甲"]);
    expect(girls.length).toBeGreaterThan(MARKET_BATCH);
    expect(mechs.length).toBeGreaterThan(girls.length);
    expect(filterMarket("", ["机娘", "高达/机甲"])).toHaveLength(girls.length + mechs.length);
    expect(filterMarket("机娘 ３０ｍｓ 发型", []).length).toBeGreaterThan(0);
    expect(filterMarket("女神装置", ["汽车"])).toEqual([]);
    expect(filterMarket("女神装置", ["机娘"]).length).toBeGreaterThan(0);
    expect(filterMarket("车模", []).length).toBeGreaterThan(0);
    expect(filterMarket("闲鱼", []).every(x => x.platform === "xianyu")).toBe(true);
    expect(filterMarket("不存在的配件编码", [])).toEqual([]);
  });
});
