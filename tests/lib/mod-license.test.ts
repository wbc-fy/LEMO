import { describe, expect, it } from "vitest";
import { canUseOriginal, hasPublicProcessed, isKnownLicense } from "../../src/lib/modparts/license";

describe("R-09 改件授权判定", () => {
  it("original 对游客开放原始件", () => {
    expect(canUseOriginal("original", "guest")).toBe(true);
  });

  it("online/display 对游客不开放原始件", () => {
    expect(canUseOriginal("online", "guest")).toBe(false);
    expect(canUseOriginal("display", "guest")).toBe(false);
    expect(canUseOriginal("", "guest")).toBe(false);
    expect(canUseOriginal("unknown", "guest")).toBe(false);
  });

  it("作者/管理员可取原始件（自检与运营）", () => {
    expect(canUseOriginal("online", "author")).toBe(true);
    expect(canUseOriginal("display", "admin")).toBe(true);
  });

  it("未知 license 按 fail-closed 处理，但已有加工件仍可播", () => {
    expect(isKnownLicense("weird")).toBe(false);
    expect(hasPublicProcessed("mod-parts/u/x.processed.v1.glb")).toBe(true);
    expect(hasPublicProcessed("")).toBe(false);
  });
});
