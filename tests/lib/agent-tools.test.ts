import { describe, expect, it } from "vitest";
import { calculateScale } from "../../src/lib/tools/scale";
import { calculatePaintRatio } from "../../src/lib/tools/paint";
import { convertColor, hexToRgb, hslToRgb, rgbToHex, rgbToHsl } from "../../src/lib/tools/color";

describe("calculateScale", () => {
  it("18m 机体 1/144 = 125mm", () => {
    expect(calculateScale({ realLengthMm: 18000, scale: 144 })).toEqual({ modelLengthMm: 125 });
  });
  it("拒绝零/负数/NaN/Infinity", () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(() => calculateScale({ realLengthMm: bad, scale: 144 })).toThrow();
      expect(() => calculateScale({ realLengthMm: 100, scale: bad })).toThrow();
    }
  });
});

describe("calculatePaintRatio", () => {
  it("10ml 漆 1:2 → 稀释剂 20ml 总 30ml", () => {
    expect(calculatePaintRatio({ paintMl: 10, thinnerParts: 2 })).toEqual({ thinnerMl: 20, totalMl: 30 });
  });
  it("0 份稀释剂 = 原漆", () => {
    expect(calculatePaintRatio({ paintMl: 5, thinnerParts: 0 })).toEqual({ thinnerMl: 0, totalMl: 5 });
  });
  it("拒绝超界比例与非法漆量", () => {
    expect(() => calculatePaintRatio({ paintMl: 10, thinnerParts: 11 })).toThrow();
    expect(() => calculatePaintRatio({ paintMl: -1, thinnerParts: 1 })).toThrow();
  });
});

describe("color 换算", () => {
  it("纯红 hex→rgb→hsl", () => {
    const out = convertColor({ hex: "ff0000" });
    expect(out.hex).toBe("#ff0000");
    expect(out.rgb).toEqual({ r: 255, g: 0, b: 0 });
    expect(out.hsl).toEqual({ h: 0, s: 100, l: 50 });
  });
  it("hsl→rgb 往返闭合", () => {
    for (const hex of ["#123456", "#abcdef", "#808080", "#00ff7f"]) {
      const rgb = hexToRgb(hex);
      expect(rgbToHex(hslToRgb(rgbToHsl(rgb)))).toBe(hex);
    }
  });
  it("灰阶 s=0", () => {
    expect(rgbToHsl({ r: 128, g: 128, b: 128 }).s).toBe(0);
  });
  it("拒绝非法 hex", () => {
    expect(() => convertColor({ hex: "#gg0000" })).toThrow();
    expect(() => convertColor({ hex: "#fff" })).toThrow();
  });
});