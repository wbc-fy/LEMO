import { describe, expect, it } from "vitest";
import {
  filterMarket,
  MARKET_BATCH,
  marketAppHref,
  marketHref,
  marketMobileHref,
} from "../../src/features/modparts/MarketParts";
import { taobaoItemIds } from "../../src/features/modparts/taobaoItemIds";

describe("改件商品目录", () => {
  const all = filterMarket("", []);
  it("来源与搜索、品类取交集，外链包含三个平台和中转商品", () => {
    expect(filterMarket("", [], undefined, "local")).toEqual([]);
    expect(filterMarket("", [], undefined, "external")).toEqual(all);
    for (const platform of ["taobao", "jd", "xianyu"] as const) {
      expect(filterMarket("", [], undefined, platform)).toEqual(all.filter(x => x.platform === platform));
    }
    const hits = filterMarket("女神装置", ["机娘"], undefined, "taobao");
    expect(hits.some(x => x.via)).toBe(true);
    expect(hits).toEqual(filterMarket("女神装置", ["机娘"]).filter(x => x.platform === "taobao"));
  });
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
        expect(taobaoItemIds[x.id]).toMatch(/^\d{8,}$/);
        expect(marketHref(x)).toBe("https://item.taobao.com/item.htm?id=" + taobaoItemIds[x.id]);
        expect(marketHref(x)).not.toContain("hooos");
      } else {
        expect(x.id).toMatch(/^\d+$/);
      }
      expect(x.image).toMatch(x.platform === "jd"
        ? /^https:\/\/img30\.360buyimg\.com\/n7\/jfs\/t\d+\//
        : /^https:\/\/img\.alicdn\.com\/bao\/uploaded\//);
    }
  });
  it("站外卡直达平台商品页；手机优先 App scheme，未装 App 回落 m 站", () => {
    const taobao = all.find(x => x.platform === "taobao" && x.via)!;
    expect(marketHref(taobao)).toMatch(/^https:\/\/item\.taobao\.com\/item\.htm\?id=\d+$/);
    expect(marketMobileHref(taobao)).toBe("https://h5.m.taobao.com/awp/core/detail.htm?id=" + taobaoItemIds[taobao.id]);
    expect(marketAppHref(taobao)).toBe("taobao://item.taobao.com/item.htm?id=" + taobaoItemIds[taobao.id]);

    const jd = all.find(x => x.platform === "jd")!;
    expect(marketHref(jd)).toBe("https://item.jd.com/" + jd.id + ".html");
    expect(marketMobileHref(jd)).toBe("https://item.m.jd.com/product/" + jd.id + ".html");
    const jdApp = marketAppHref(jd)!;
    expect(jdApp).toMatch(/^openapp\.jdmobile:\/\/virtual\?params=/);
    expect(decodeURIComponent(jdApp.split("params=")[1])).toContain('"skuId":"' + jd.id + '"');

    const xianyu = all.find(x => x.platform === "xianyu")!;
    expect(marketHref(xianyu)).toBe("https://www.goofish.com/item?id=" + xianyu.id + "&categoryId=126860318");
    expect(marketAppHref(xianyu)).toBe("fleamarket://item?id=" + xianyu.id);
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
  it("寿屋身体改件可按系列、部位、编号和肤色检索", () => {
    const body = filterMarket("寿屋身体改件", []);
    expect(body.length).toBeGreaterThanOrEqual(13);
    expect(body.every(x => x.category === "机娘" && x.title.includes("寿屋"))).toBe(true);
    expect(filterMarket("壽屋 素体改件", [])).toEqual(body);
    expect(filterMarket("寿屋女神装置身体改件", []).length).toBeGreaterThanOrEqual(6);
    expect(filterMarket("寿屋上半身 肤色B", ["机娘"])[0]?.price).toBe("28.7");
    expect(filterMarket("寿屋 MSG02 下身", [])[0]?.price).toBe("39.5");
    expect(filterMarket("Kotobukiya KP832 肤色B", [])[0]?.platform).toBe("jd");
    expect(filterMarket("寿屋肩膀 FG041", [])[0]?.price).toBe("22");
    expect(filterMarket("寿屋身体改件", ["汽车"])).toEqual([]);
  });
  it("第三方身体改件与原厂件分开检索，不推断打印工艺", () => {
    const studio = filterMarket("女神装置第三方身体改件", []);
    expect(studio.some(x => x.title.includes("龙魔改件"))).toBe(true);
    expect(studio.every(x => x.studioBody === "女神装置专用")).toBe(true);
    expect(filterMarket("女神装置第三方工作室专用身体改件", ["机娘"])).toEqual(studio);
    expect(filterMarket("Megami Device 专用 素体", [])).toEqual(studio);
    expect(filterMarket("女神装置 D-house 苍炎", [])).toEqual([]);
    expect(filterMarket("女神装置第三方通用素体", [])).toEqual([]);
    expect(filterMarket("寿屋 工作室 素体", ["机娘"])).toEqual(studio);
    expect(filterMarket("D-house 苍炎", [])[0]?.price).toBe("65");
    expect(filterMarket("龙魔 玉藻前 光固化", [])).toEqual([]);
  });
  it("通用改造件标明接口限制，可按工作室、型号和部件组合查询", () => {
    const rows = filterMarket("第三方通用素体", ["机娘"]);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.every(x => x.studioBody === "通用")).toBe(true);
    expect(filterMarket("女神装置", []).some(x => x.studioBody === "通用" || x.studioBody === "兼容")).toBe(false);
    expect(filterMarket("宸玑再构", [])[0]?.price).toBe("30");
    expect(filterMarket("86TOYS半包胶 T86-ST01", [])[0]?.price).toBe("68");
    expect(filterMarket("D-house王权素体", [])[0]?.price).toBe("74");
    expect(filterMarket("宸玑 2.0 XL", [])[0]?.via?.shop).toBe("鱼贩的模玩屋");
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
