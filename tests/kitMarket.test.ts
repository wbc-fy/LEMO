import { expect, it } from "vitest";
import { activeKitIds, fitSummary, kitUrl } from "../src/lib/kitMarket";

const kits = new Map([["a", { id: "a", name: "甲" }], ["b", { id: "b", name: "乙" }]]);
it("忽略已删除藏品，仅用机体 ID 识别展柜适配", () => {
  const ids = activeKitIds(new Map([["1", "a"], ["2", "b"]]), [{ id: "2" }]);
  expect([...ids]).toEqual(["b"]);
  expect(fitSummary({ kitIds: ["a", "b"] }, kits, ids)).toBe("展柜适配 · 乙");
  expect(fitSummary({ kitIds: [], fitText: "乙" }, kits, ids)).toBe("乙");
  expect(fitSummary({ kitIds: ["unknown"] }, kits, ids)).toBe("未标注适配机体");
});
it("筛选地址可清除且不会串入其他参数", () => {
  expect(kitUrl("")).toBe("/mod-parts");
  expect(kitUrl("a&b")).toBe("/mod-parts?kit=a%26b");
});
