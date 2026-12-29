import { expect, it } from "vitest";
import { createTapLinePicker } from "@lemo/mascot/tapLines";

it("切换等级延续点击节奏，越界等级取最高档，非法等级取首档", () => {
  const draw = createTapLinePicker(["common"], [["first"], ["last"]]);
  expect([99, 1, 2, 0, 2, 1, 1.5].map(draw)).toEqual([
    "last", "common", "common", "first", "common", "common", "first",
  ]);
});

it("各档独立洗牌，跨轮不连抽同一句", () => {
  const draw = createTapLinePicker(["x", "y"], [["a", "b"], ["c", "d"]]);
  const lines = Array.from({ length: 10 }, (_, i) => draw(i === 3 ? 2 : 1));
  expect(new Set([lines[0], lines[6]])).toEqual(new Set(["a", "b"]));
  expect(["c", "d"]).toContain(lines[3]);
  expect(lines[9]).not.toBe(lines[6]);
  expect(lines[2]).not.toBe(lines[4]);
});

it("缺少通用池或等级池时在创建阶段报错", () => {
  expect(() => createTapLinePicker([], [["a"]])).toThrow(RangeError);
  expect(() => createTapLinePicker(["x"], [])).toThrow(RangeError);
  expect(() => createTapLinePicker(["x"], [["a"], []])).toThrow(RangeError);
});
