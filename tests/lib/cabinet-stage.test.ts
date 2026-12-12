import { describe, expect, it } from "vitest";
import { lineup, removeBackground } from "../../src/features/cabinet/matte";

describe("展柜布展", () => {
  it("保护主体内部的同色区域，可手动清除", () => {
    const pixels = new Uint8ClampedArray(5 * 5 * 4).fill(255);
    for (const i of [6, 7, 8, 11, 13, 16, 17, 18]) pixels[i * 4] = 0;
    expect(removeBackground(pixels, 5, 5)).toBe(true);
    expect(pixels[3]).toBe(0);
    expect(pixels[51]).toBe(255);
    removeBackground(pixels, 5, 5, [2, 2]);
    expect(pixels[51]).toBe(0);
    expect(pixels[27]).toBe(255);
  });
  it("整图同色不误删", () => {
    const pixels = new Uint8ClampedArray(36).fill(255);
    expect(removeBackground(pixels, 3, 3)).toBe(false);
    expect(pixels.every((n) => n === 255)).toBe(true);
  });
  it.each([0, 1, 2, 3, 5, 12, 80, 128])("%i 件均有独立展位", (n) => {
    const slots = lineup(n);
    expect(new Set(slots.map((s) => s.x + "," + s.y)).size).toBe(n);
    expect(slots.every((s) => s.x >= 0 && s.x <= 1 && s.y > 0 && s.y <= 1.000001)).toBe(true);
  });
});
