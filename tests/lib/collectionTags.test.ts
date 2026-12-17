import { describe, it, expect } from "vitest";
import { changeBrand, changeLine, productTags } from "../../src/lib/collectionTags";
import { ownedModelSchema } from "../../src/lib/schemas";
import { addItemFormSchema, ADD_ITEM_DEFAULT } from "../../src/lib/formSchemas";
import { matches, tagOptions, emptyFilters } from "../../src/features/cabinet/browse";
import { marketByIds, marketKey } from "../../src/features/modparts/MarketParts";

const kit = { id: "doll", brand: "寿屋", name: "女神装置 BUSTER DOLL" };
const line = "寿屋 · 女神装置";

describe("藏品站内标签", () => {
  it("选具体型号带出厂商、产品线和名称，保留自定义名称", () => {
    expect(productTags(kit)).toEqual({ kitId: kit.id, productLine: line, name: kit.name, brand: kit.brand });
    expect(productTags(kit, "我的一号机").name).toBe("我的一号机");
    expect(productTags(kit, "旧型号", "旧型号").name).toBe(kit.name);
  });
  it("支持只选产品线，切换厂商清除旧型号和系列，保留用过的改件", () => {
    const a = { ...productTags(kit), modPartIds: ["a"] };
    expect(changeLine(a, "万代 · 高达")).toMatchObject({ brand: "万代", productLine: "万代 · 高达", kitId: "", modPartIds: ["a"] });
    expect(changeBrand(a, "万代")).toMatchObject({ brand: "万代", productLine: "", kitId: "", modPartIds: ["a"] });
  });
  it("市场条目只认目录键，不接受外部链接。两类改件共用数量上限", () => {
    const id = "jd:10240411821525";
    expect(marketByIds([id, "https://invalid.test"]).map(marketKey)).toEqual([id]);
    const data = { ...ADD_ITEM_DEFAULT, name: "我的藏品", productLine: line, marketPartIds: [id] };
    expect(addItemFormSchema.parse(data).marketPartIds).toEqual([id]);
    expect(addItemFormSchema.safeParse({ ...data, modPartIds: Array(20).fill("part") }).success).toBe(false);
  });
  it("旧数据和损坏的扩展字段不丢藏品，产品线可搜索和筛选", () => {
    const base = { id: "m", ownerId: "u", modelName: "一号机", addedAt: "2026-12-16", status: "display" };
    expect(ownedModelSchema.parse(base).id).toBe("m");
    const item = ownedModelSchema.parse({ ...base, productLine: line, marketPartIds: "bad" });
    expect(item.marketPartIds).toBeUndefined();
    expect(tagOptions([item])).toContain(line);
    expect(matches(item, emptyFilters, "女神装置", false)).toBe(true);
    expect(matches(item, { ...emptyFilters, tags: [line] }, "", true)).toBe(true);
  });
});
