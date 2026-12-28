import { expect, it } from "vitest";
import { cabinetPicks } from "@/lib/cabinetPicks";
import { megami } from "@/lib/modPartFits";
import type { Kit, ModPart } from "@/lib/types";

const a = { id: "a", brand: "寿屋", name: "女神装置 朱罗 忍者" } as Kit;
const b = { ...a, id: "b", name: "女神装置 皇巫" };
function part(id: string, kitIds: string[], fitScopes: string[] = []) {
  return { id, status: "published", kitIds, fitScopes, likeCount: 0 } as ModPart;
}

it("指定型号优先于全系，去重并说明实际命中的展柜款", () => {
  const scoped = { ...part("series", [], [megami]), likeCount: 50 };
  const exact = part("exact", ["b"], [megami]);
  expect(cabinetPicks([a, b], [scoped, exact, exact])).toEqual([
    { part: exact, kit: b, exact: true }, { part: scoped, kit: a, exact: false },
  ]);
});

it("不把相近规格、同名、草稿和未关联藏品当作适配依据", () => {
  const rows = [
    part("style", [], [megami + " · 皇巫"]),
    { ...part("other", ["b"]), title: a.name, fitText: a.name },
    { ...part("hidden", ["a"]), status: "draft" } as ModPart,
  ];
  expect(cabinetPicks([a], rows)).toEqual([]);
  expect(cabinetPicks([], [part("x", ["b"])])).toEqual([]);
});
