/**
 * M1-g 摆位 transform 契约测试：schema 的保守兜底 + 消费端 clamp 的夹取边界。
 * 红线教义同款：脏 placement 不许让整行静默消失（.catch(undefined) = 回落无摆位旧形态），
 * 也不许把相机带崩（clampPlacement 夹住 REST 能写进来的任何数字）。
 */
import { describe, expect, it } from "vitest";

import { modPartRowSchema, modPlacementSchema } from "../../src/lib/schemas";
import { DEFAULT_PLACEMENT, STAND_VERSION, clampPlacement, degToRad, radToDeg } from "../../src/features/modparts/placement";

const ROW = {
  id: "mp1",
  authorId: "u1",
  title: "探针",
  license: "online",
  status: "published",
};

describe("modPlacementSchema：脏值兜 undefined，不拖整行消失", () => {
  it("合法形状 → 原样解析", () => {
    const pl = { p: [0, 1.2, 0], r: [0, 0.5, 0], s: 1.5, standV: STAND_VERSION };
    expect(modPlacementSchema.parse(pl)).toEqual(pl);
  });

  it("p 长度不对 / s 非正 / standV 非整数 → 拒（由行 schema 兜 undefined）", () => {
    expect(modPlacementSchema.safeParse({ p: [0, 1], r: [0, 0, 0], s: 1, standV: 1 }).success).toBe(false);
    expect(modPlacementSchema.safeParse({ p: [0, 1, 0], r: [0, 0, 0], s: -1, standV: 1 }).success).toBe(false);
    expect(modPlacementSchema.safeParse({ p: [0, 1, 0], r: [0, 0, 0], s: 1, standV: 1.5 }).success).toBe(false);
  });

  it("行带脏 placement → 行仍在、placement=undefined（保守侧教义：宁可没摆位不可没行）", () => {
    const row = modPartRowSchema.safeParse({ ...ROW, placement: { p: [0], r: "x", s: -5 } });
    expect(row.success).toBe(true);
    expect(row.success && row.data.placement).toBeUndefined();
  });

  it("行无 placement → undefined（存量行走无支架旧形态）", () => {
    const row = modPartRowSchema.safeParse(ROW);
    expect(row.success && row.data.placement).toBeUndefined();
  });
});

describe("clampPlacement：REST 能写任何数字，场景不能被带崩", () => {
  it("滑杆内原值不动", () => {
    expect(clampPlacement(DEFAULT_PLACEMENT)).toEqual(DEFAULT_PLACEMENT);
  });

  it("越界夹到边界（p ±10 / 旋转 ±360° / s [0.01,20]）", () => {
    const wild = { p: [999, -999, 999], r: [99, -99, 99], s: 9999, standV: STAND_VERSION };
    const c = clampPlacement(wild);
    expect(c.p).toEqual([10, -10, 10]);
    expect(Math.abs(radToDeg(c.r[0]))).toBeCloseTo(360, 6);
    expect(c.s).toBe(20);
  });

  it("非有限值回落默认（NaN/Infinity/缺字段都算脏）", () => {
    const nan = { p: [NaN, Infinity, 0], r: [0, NaN, 0], s: NaN, standV: STAND_VERSION };
    const c = clampPlacement(nan);
    expect(c.p[0]).toBe(0);
    expect(c.p[1]).toBe(DEFAULT_PLACEMENT.p[1]);
    expect(c.s).toBe(1);
    expect(Number.isFinite(c.r[1])).toBe(true);
  });

  it("standV 截断为整数", () => {
    expect(clampPlacement({ ...DEFAULT_PLACEMENT, standV: 2.7 }).standV).toBe(2);
  });

  it("角度/弧度往返不漂（滑杆度数 ↔ 存储弧度）", () => {
    expect(radToDeg(degToRad(37))).toBeCloseTo(37, 9);
  });
});
