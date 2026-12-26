import { describe, expect, it } from "vitest";
import { brandOrigin, originRequirement } from "../../src/lib/knowledge/origin";

describe("品牌产地", () => {
  it("按品牌名区分国内与海外，别名先归一", () => {
    for (const brand of [
      "万代",
      "Bandai",
      "寿屋",
      "Kotobukiya",
      "Good Smile",
      "田宫",
      "Hot Toys",
      "千值练",
    ])
      expect(brandOrigin(brand)).toBe("海外");
    for (const brand of [
      "酋长大陆",
      "摩动核",
      "和模线",
      "橘猫工业",
      "蜗之壳",
      "藏道模型",
      "小号手",
      "暗源 JOYTOY",
    ])
      expect(brandOrigin(brand)).toBe("国内");
    // 未登记的品牌不猜，避免把新厂误判成国产或海外。
    expect(brandOrigin("某某新厂")).toBeUndefined();
  });

  it("从原话解析产地要求，否定和取消要能反过来", () => {
    expect(
      originRequirement("给我推荐一下国内小比例可动适合把玩的人形机甲模型"),
    ).toBe("国内");
    expect(originRequirement("要国产的，拼装")).toBe("国内");
    expect(originRequirement("不要国产")).toBe("海外");
    expect(originRequirement("日本牌子有哪些")).toBe("海外");
    expect(originRequirement("不要日本的")).toBe("国内");
    expect(originRequirement("国产和日本都行")).toBeUndefined();
    expect(originRequirement("产地不限")).toBeUndefined();
    expect(originRequirement("随便看看")).toBeUndefined();
  });

  it("问渠道和价格时，「国内」不是品牌产地条件", () => {
    expect(originRequirement("国内价格多少")).toBeUndefined();
    expect(originRequirement("国内能买到吗")).toBeUndefined();
  });

  it("跨轮继承：用户第二轮只说风格时，产地限制仍然生效", () => {
    expect(
      originRequirement(
        "要机甲，军事风",
        "给我推荐一下国内小比例可动人形机甲模型\n我不是说国内了吗",
      ),
    ).toBe("国内");
    expect(
      originRequirement("要机甲，军事风", "之前只看日本的\n现在换个风格"),
    ).toBe("海外");
    // 后面明确取消时，前面的限制作废。
    expect(
      originRequirement("产地不限", "给我推荐国内小比例模型"),
    ).toBeUndefined();
  });
});
