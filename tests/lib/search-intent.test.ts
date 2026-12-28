import { describe, expect, it } from "vitest";
import { firstGroup, searchIntent, userKeyword, withoutCondition } from "@/lib/searchIntent";

describe("玩家搜索条件", () => {
  it.each([
    ["200以内的寿屋机娘", "寿屋机娘", 0, 20000],
    ["万代 100到200元", "万代", 10000, 20000],
    ["２００元以下的机甲", "机甲", 0, 20000],
    ["预算￥99.90 元 HG", "HG", 0, 9990],
    ["预算200元以内的寿屋机娘", "寿屋机娘", 0, 20000],
    ["低于100元 高于50.50元 元祖", "元祖", 5051, 9999],
    ["RX-78-2 100元以上", "RX-78-2", 10000, Infinity],
    ["1/144 RG 2.0 50-150元", "1/144 RG 2.0", 5000, 15000],
  ] as const)("%s", (q, keyword, min, max) => {
    expect(searchIntent(q).filter).toMatchObject({ keyword, budget: { min, max } });
  });
  it("保留编号、比例、版本、商品名和不明确的数字", () => {
    for (const q of ["RX-78-2", "1/144", "1/144以下", "元祖2.0", "MG 200", "RX782", "4543112851390", "预算不足"]) {
      expect(searchIntent(q).filter).toBeUndefined();
    }
    expect(searchIntent("星尘").chips).toEqual([]);
  });
  it("删除单个条件仍保留机型、版本、排除词和其他筛选", () => {
    const { chips } = searchIntent("万代元祖二点零水贴 不要初音 200以内");
    expect(chips.map(c => c.label)).toEqual(["万代", "元祖", "2.0", "水贴", "排除 初音", "200以内"]);
    expect(withoutCondition(chips, 1)).toBe("万代 2.0 水贴 -初音 200以内");
    expect(withoutCondition(chips, 5)).toBe("万代 元祖 2.0 水贴 -初音");
    expect(withoutCondition(searchIntent("200元以内").chips, 0)).toBe("");
    expect(searchIntent("最近发售的万代 200元以内").filter).toMatchObject({ keyword: "万代", recent: true });
    expect(searchIntent("最近发售的国产机甲").filter).toMatchObject({ keyword: "机甲", origin: "国内", recent: true });
    expect(searchIntent("海外代购").filter).toBeUndefined();
  });
  it("综合分组依据显式意图、准确昵称和乐模号选择首组", () => {
    expect(firstGroup("强自水贴")).toBe("parts");
    expect(firstGroup("RG 元祖 2.0")).toBe("models");
    expect(firstGroup("样机", undefined, true)).toBe("parts");
    expect(firstGroup("喷涂教程")).toBe("notes");
    expect(firstGroup("星尘", { name: "星尘工坊" })).toBe("models");
    expect(firstGroup("星尘", { name: "星尘" })).toBe("users");
    expect(firstGroup("BOB", { name: "测试", handle: "bob" })).toBe("users");
    expect(firstGroup("@bob")).toBe("users");
    expect(userKeyword("＠bob")).toBe("bob");
    expect(userKeyword("a@b")).toBe("a@b");
  });
});
