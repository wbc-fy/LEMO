import { expect, it } from "vitest";
import { computeOverviewLayout } from "@lemo/viewer-3d/overviewLayout";
import { partWorldSize } from "@lemo/viewer-3d/partGeometry";
import { partVisibilityTarget } from "@lemo/viewer-3d/partVisibility";
import { computeOverviewLayout as oldLayout } from "@/features/build/overviewLayout";
import { partWorldSize as oldSize } from "@/features/build/partGeometry";
import { partVisibilityTarget as oldVisibility } from "@/features/build/partVisibility";

it("旧工作台与共享包使用相同的计算函数", () => {
  expect(oldLayout).toBe(computeOverviewLayout);
  expect(oldSize).toBe(partWorldSize);
  expect(oldVisibility).toBe(partVisibilityTarget);
});

it("保留缺省尺寸、截面下限、厚度上下限和异常厚度回退", () => {
  expect(partWorldSize({})).toMatchObject({ w: 40 / 26, h: 30 / 26 });
  expect(partWorldSize({ size: { w: 0, h: 1 } })).toEqual({
    w: 0.24, h: 0.24, d: 0.16, radius: 0.048,
  });
  expect(partWorldSize({ size: { w: 52, h: 52 } }).d).toBe(0.55);
  expect(partWorldSize({ size: { w: NaN, h: 52 } }).d).toBe(0.16);
});

it("按板件首现顺序分组，组内超宽换行，包围盒居中", () => {
  const size = { w: 130, h: 26 };
  const { posById, extent } = computeOverviewLayout([
    { id: "b1", runnerId: "B", size },
    { id: "a", runnerId: "A", size },
    { id: "b2", runnerId: "B", size },
  ]);
  expect(extent.width).toBe(5);
  expect(extent.height).toBeCloseTo(4.85);
  expect(posById.b1[1]).toBeCloseTo(-posById.a[1]);
  expect(posById.b1[1] - posById.b2[1]).toBeCloseTo(1.7);
  expect(posById.b2[1] - posById.a[1]).toBeCloseTo(2.15);
  expect(computeOverviewLayout([])).toEqual({ posById: {}, extent: { width: 1, height: 1 } });
});

it("减少动画时仍显示总览中的未安装零件", () => {
  expect(partVisibilityTarget({
    installed: false, ghost: false, overview: true, reducedMotion: true,
  })).toEqual({ appear: 1, fly: 1, layout: 1 });
});
