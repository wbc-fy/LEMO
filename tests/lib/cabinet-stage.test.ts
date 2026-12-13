import { describe, expect, it } from "vitest";
import { lineup, removeBackground } from "../../src/features/cabinet/matte";

import { exhibition, featuredIds } from "../../src/features/cabinet/featured";
import { mockOwnedModels } from "../../src/lib/mock/cabinet";

describe("镇柜作品", () => {
  const models = mockOwnedModels.map((m, i) => ({
    ...m,
    id: String(i),
    cover: { ...m.cover, url: i === 0 ? undefined : "/" + i },
  }));
  it("只选有图且可见的藏品，去重后保留点击顺序，最多五件", () => {
    expect(featuredIds(["0", "5", "5", "7", "2", "丢失", 3, "4", "1", "6"], models)).toEqual([
      "5",
      "7",
      "2",
      "4",
      "1",
    ]);
    expect(featuredIds({ bad: true }, models)).toEqual([]);
  });
  it("部分照片失效不影响其余镇柜作品，全部失效回退自动陈列", () => {
    expect(exhibition(models, ["3", "1", "2"], ["/1"]).map((m) => m.id)).toEqual(["3", "2"]);
    expect(exhibition(models, ["3"], ["/3"])[0].id).toBe("1");
    expect(exhibition(models.slice(0, 1), ["3"], [])).toEqual([]);
  });
});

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
