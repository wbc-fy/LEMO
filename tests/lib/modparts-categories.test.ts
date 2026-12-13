/**
 * 改件品类白名单/规范化（Batch 02B 多选筛选的唯一真相源）。
 * 服务端 filter 与快照解析共用：这里错一个，UI 与数据就会各说各话。
 */
import { describe, expect, it } from "vitest";
import { MODPART_CATEGORY_KEYS, normalizeModPartCategories } from "../../src/lib/config";
import { DISCOVERY_CATEGORIES } from "../../src/features/modparts/useModPartDiscovery";

describe("normalizeModPartCategories", () => {
  it("白名单内的值：去重 + 码点排序（点选顺序无关）", () => {
    expect(normalizeModPartCategories(["原创", "机娘", "机娘"])).toEqual(["原创", "机娘"]);
    expect(normalizeModPartCategories(["机娘", "原创"])).toEqual(normalizeModPartCategories(["原创", "机娘"]));
  });

  it("白名单外的值、空串、非字符串一律丢弃", () => {
    expect(normalizeModPartCategories(["机娘", "不存在", "", "  ", 42, null, undefined, {}])).toEqual(["机娘"]);
    expect(normalizeModPartCategories(["不存在"])).toEqual([]);
  });

  it("去首尾空格后匹配", () => {
    expect(normalizeModPartCategories([" 机娘 "])).toEqual(["机娘"]);
  });

  it("空/非数组输入 = 全部品类（空数组）", () => {
    for (const bad of [undefined, null, "机娘", 42, {}]) {
      expect(normalizeModPartCategories(bad)).toEqual([]);
    }
    expect(normalizeModPartCategories([])).toEqual([]);
  });

  it("不改入参", () => {
    const input = ["原创", "机娘"];
    normalizeModPartCategories(input);
    expect(input).toEqual(["原创", "机娘"]);
  });
});

describe("品类清单同源", () => {
  it("白名单 = 发现页品类清单去掉「全部」且顺序一致", () => {
    const fromDiscovery = DISCOVERY_CATEGORIES.filter((c) => c.key).map((c) => c.key);
    expect([...MODPART_CATEGORY_KEYS]).toEqual(fromDiscovery);
  });

  it("「全部」不是可选项（它只是「不筛」的 UI 表示）", () => {
    expect(MODPART_CATEGORY_KEYS).not.toContain("全部");
    expect(MODPART_CATEGORY_KEYS).toContain("机娘");
    expect(MODPART_CATEGORY_KEYS).toContain("高达/机甲");
  });
});
