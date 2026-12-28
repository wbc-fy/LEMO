import { expect, it } from "vitest";
import { identifiesPartTarget, partCandidates, partIntent } from "@/lib/partTarget";

it("部分名称即使只匹配一款也保留原词，完整名称和编号可自动选中", () => {
  const kit = { id: "a", name: "星尘级 白银骑士团 克尔柏洛斯", machineCode: "RX-78-2" };
  expect(partCandidates("星尘", [kit])).toEqual([kit]);
  expect(identifiesPartTarget("星尘", kit)).toBe(false);
  expect(identifiesPartTarget(kit.name, kit)).toBe(true);
  expect(identifiesPartTarget("RX782", kit)).toBe(true);
});

it("保留适配目标机体的版本和排除条件，通用后缀不参与改件文字检索", () => {
  expect(partIntent("RG元祖2.0手型 不要初音")).toEqual({ model: "RG 元祖 2.0 -初音", accessory: "手型" });
  expect(partIntent("强自适配大翅膀")).toEqual({ model: "强自", accessory: "大翅膀" });
  expect(partIntent("RX782水贴")).toEqual({ model: "RX-78-2", accessory: "水贴" });
  expect(partIntent("沙扎比改件")).toEqual({ model: "沙扎比", accessory: "" });
  for (const word of ["强自教程", "水贴", "不知名背包", "白毛机娘"]) {
    expect(partIntent(word)).toEqual({ model: word, accessory: "" });
  }
});

it("型号和版本都要一致，简介提到的版本、厂商或等级不能单独决定适配", () => {
  const kits = [
    { id: "a", name: "RG RX-78-2 Ver.2.0", brand: "万代" },
    { id: "b", name: "RG RX-78-2 Ver.1.0", intro: "与 2.0 对比" },
    { id: "c", name: "RG RX-178 Ver.2.0", intro: "对照 RX-78-2" },
    { id: "d", name: "RG RX-78-2 Ver.2.0 初音" },
  ];
  expect(partCandidates("RG RX782 2.0 -初音", kits)).toEqual([kits[0]]);
  expect(partCandidates("RG", kits)).toEqual([]);
  expect(partCandidates("万代", kits)).toEqual([]);
  expect(partCandidates("对照", kits)).toEqual([]);
  expect(partCandidates("RX782", kits)).toEqual([kits[0], kits[1], kits[3]]);
});
