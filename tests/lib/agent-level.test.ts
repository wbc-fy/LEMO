import { describe, expect, it } from "vitest";
import { expGain, levelInfo } from "../../src/lib/agent/level";

describe("levelInfo", () => {
  it("0 经验 = Lv.1 初识 进度 0", () => {
    const l = levelInfo(0);
    expect(l.level).toBe(1);
    expect(l.name).toBe("初识");
    expect(l.into).toBe(0);
    expect(l.progress).toBe(0);
  });
  it("150 经验 = Lv.2 熟悉 进度 50/100", () => {
    const l = levelInfo(150);
    expect(l.level).toBe(2);
    expect(l.name).toBe("熟悉");
    expect(l.into).toBe(50);
    expect(l.progress).toBe(0.5);
  });
  it("超高等级名字封顶但等级数继续涨", () => {
    const l = levelInfo(10000);
    expect(l.level).toBe(101);
    expect(l.name).toBe("心有灵犀");
  });
  it("非法经验回落 0", () => {
    expect(levelInfo(NaN).level).toBe(1);
    expect(levelInfo(-5).into).toBe(0);
  });
});

describe("expGain", () => {
  it("无工具 +10，有工具 +15", () => {
    expect(expGain(0)).toBe(10);
    expect(expGain(2)).toBe(15);
  });
});