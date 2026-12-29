import { expect, expectTypeOf, it } from "vitest";
import * as placement from "@lemo/mod-parts/placement";
import * as legacy from "../../src/features/modparts/placement";
import type { ModPlacement } from "../../src/lib/types";

it("编辑器和场景继续共用同一套摆位定义", () => {
  expectTypeOf<placement.ModPlacement>().toEqualTypeOf<ModPlacement>();
  expect(legacy.clampPlacement).toBe(placement.clampPlacement);
  expect(legacy.DEFAULT_PLACEMENT).toBe(placement.DEFAULT_PLACEMENT);
  expect(legacy.SLIDER_BOUNDS).toBe(placement.SLIDER_BOUNDS);
});

it("保留滑杆外的有效位置，补齐缺轴并限制最小缩放，不改输入", () => {
  const source = { p: [3], r: [-9, 1], s: -1, standV: NaN };
  const result = placement.clampPlacement(source);
  expect(result).toEqual({ p: [3, 1.2, 0], r: [-2 * Math.PI, 1, 0], s: 0.01, standV: 1 });
  expect(source).toEqual({ p: [3], r: [-9, 1], s: -1, standV: NaN });
});
