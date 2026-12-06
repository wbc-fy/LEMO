import { describe, expect, it } from "vitest";
import { canUseOriginal, hasPublicProcessed, isKnownLicense, resolveModFile } from "../../src/lib/modparts/license";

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

describe("R-09 play-url 键选择", () => {
  const glbKey = "mod-parts/u/x.glb";
  const processedKey = "mod-parts/u/x.processed.v1.glb";

  it("online/display 游客 prefer=original → forbidden", () => {
    expect(resolveModFile({ license: "online", role: "guest", glbKey, processedKey, prefer: "original" }))
      .toEqual({ ok: false, error: "forbidden" });
    expect(resolveModFile({ license: "display", role: "guest", glbKey, processedKey, prefer: "original" }))
      .toEqual({ ok: false, error: "forbidden" });
  });

  it("online 游客无 processed → not_found（不再回落 glbKey）", () => {
    expect(resolveModFile({ license: "online", role: "guest", glbKey, processedKey: "", prefer: "processed" }))
      .toEqual({ ok: false, error: "not_found" });
  });

  it("display 游客有 processed → processed", () => {
    expect(resolveModFile({ license: "display", role: "guest", glbKey, processedKey, prefer: "processed" }))
      .toEqual({ ok: true, key: processedKey, kind: "processed" });
  });

  it("original 游客 → original；作者 online → original", () => {
    expect(resolveModFile({ license: "original", role: "guest", glbKey, processedKey, prefer: "original" }))
      .toEqual({ ok: true, key: glbKey, kind: "original" });
    expect(resolveModFile({ license: "online", role: "author", glbKey, processedKey: "", prefer: "processed" }))
      .toEqual({ ok: true, key: glbKey, kind: "original" });
  });
});
