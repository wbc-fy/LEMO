import { describe, expect, it } from "vitest";
import { filterMarket, MARKET_BATCH } from "../../src/features/modparts/MarketParts";

describe("改件商品目录", () => {
  const all = filterMarket("", []);
  it("商品编号、标题和缩略图唯一，只有三家平台", () => {
    expect(new Set(all.map(x => x.platform))).toEqual(new Set(["xianyu", "jd", "taobao"]));
    expect(new Set(all.map(x => x.platform + x.id)).size).toBe(all.length);
    expect(new Set(all.map(x => x.image)).size).toBe(all.length);
    expect(new Set(all.map(x => x.title)).size).toBe(all.length);
    for (const x of all) {
      expect(x.id).toMatch(/^\d+$/);
      expect(x.image).toMatch(x.platform === "jd"
        ? /^https:\/\/img30\.360buyimg\.com\/n7\/jfs\/t\d+\//
        : /^https:\/\/img\.alicdn\.com\/bao\/uploaded\//);
    }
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
