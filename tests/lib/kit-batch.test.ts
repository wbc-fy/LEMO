import { it, expect } from "vitest";
import { displayKitTitle } from "../../src/lib/kitText";
import { batchTerms } from "../../src/lib/kitTags/batch";
import { resolveTags, defineTag } from "../../src/lib/kitTags/model";
import { kitMatcher, kitSearchText } from "../../src/lib/kitMatching";

it("新到货商品沿用受控中文译名并保留版本，未知角色不猜译", () => {
  const kit = { id: "new", name: "Frame Arms Girl Ray Falx DX-08" };
  expect(displayKitTitle(kit)).toBe("机甲少女 闪镰 DX-08 · " + kit.name);
  expect(displayKitTitle({ ...kit, localizedName: "人工译名" })).toBe("人工译名 · " + kit.name);
  expect(displayKitTitle({ ...kit, name: "Nova Ray Falxion" })).toBe("Nova Ray Falxion");
});

it("未补录的新款和仅有机体编号的档案也能按别名检索", () => {
  const query = { keyword: "万代元祖2.0", grade: "", scale: "", brand: "" };
  const kit = { id: "k", brand: "万代", name: "RG RX-78-2 Gundam Ver.2.0" };
  expect(displayKitTitle(kit)).toBe("RG RX-78-2 元祖高达 Ver.2.0 · " + kit.name);
  expect(kitMatcher(query)({ ...kit, name: "高达 Ver.2.0", machineCode: "RX782" })).toBe(true);
  expect(kitMatcher(query)({ ...kit, name: "高达 Ver.2.0", machineCode: "RX-78-20" })).toBe(false);
  expect(kitMatcher({ ...query, keyword: "处刑人" })({ id: "e", name: "Bullet Knights Executioner" })).toBe(true);
});

it("全库补词按版本生效，尊重否定与错版，不计入图像投票", () => {
  const kit = { id: "auto00000000001", name: "Pilot DX", brand: "测试", sourceUrl: "https://example.org/dx", version: "DX", productNo: "AB123" };
  const raw = { ...kit, styles: ["战术", "机娘"], aliases: ["飞鹰"], gear: ["突击步枪", "盾牌"] };
  const snapshot = resolveTags(kit.id, "1", [], {
    kit: kit.id, edition: "1", head: "h",
    payload: JSON.stringify([{ tagId: defineTag("盾牌").tagId, scope: "default", polarity: "absent" }]),
  });
  const terms = batchTerms(kit, raw, snapshot);
  expect(terms).toEqual(["飞鹰", "战术", "机娘", "突击步枪"]);
  expect(snapshot.tags).toHaveLength(1);
  for (const field of ["brand","name","sourceUrl","version","productNo","gear"]) {
    expect(batchTerms(kit, { ...raw, [field]: "其他" }, snapshot)).toEqual([]);
  }
  for (const keyword of ["战术机娘", "飞鹰 突击步枪"]) {
    expect(kitMatcher({ keyword, brand: "", grade: "", scale: "" })(kit, kitSearchText(kit, terms))).toBe(true);
  }
});
