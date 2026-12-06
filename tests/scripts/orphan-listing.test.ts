import { describe, expect, it } from "vitest";
import { normalizeListing } from "../../scripts/lib/orphan-listing.mjs";

/**
 * rclone 清单归一化（#93 复审）：
 * 相对 Path 必须补成完整对象键；越界/绝对/`..`/异桶清单一律拒绝。
 */
describe("normalizeListing", () => {
  it("相对路径补前缀成完整键", () => {
    const r = normalizeListing(
      [{ Path: "u1/a.processed.v1-tok.glb", Size: 12, ModTime: "2026-11-01T00:00:00Z" }],
      { bucket: "lemo-mods", prefix: "mod-parts/" }
    );
    expect(r.ok).toBe(true);
    expect(r.entries[0]).toMatchObject({ key: "mod-parts/u1/a.processed.v1-tok.glb", size: 12 });
  });

  it("已经带完整前缀的键不重复拼接", () => {
    const r = normalizeListing([{ Path: "mod-parts/u1/b.glb" }], { bucket: "b", prefix: "mod-parts/" });
    expect(r.entries[0].key).toBe("mod-parts/u1/b.glb");
  });

  it("拒绝上跳、绝对路径、协议前缀", () => {
    const r = normalizeListing(
      [{ Path: "../secret.glb" }, { Path: "/etc/passwd" }, { Path: "oss://other/x.glb" }],
      { bucket: "b", prefix: "mod-parts/" }
    );
    expect(r.ok).toBe(false);
    expect(r.entries).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual(["unsafe-path", "unsafe-path", "unsafe-path"]);
  });

  it("异桶清单整体拒绝", () => {
    const r = normalizeListing([{ Path: "u1/a.glb", Bucket: "other-bucket" }], { bucket: "lemo-mods", prefix: "mod-parts/" });
    expect(r.ok).toBe(false);
    expect(r.rejected[0].reason).toBe("bucket-mismatch:other-bucket");
  });

  it("非法前缀与非法根结构拒绝", () => {
    expect(normalizeListing([{ Path: "a.glb" }], { bucket: "b", prefix: "../" }).rejected[0].reason).toBe("bad-prefix");
    expect(normalizeListing({ nope: 1 }, { bucket: "b", prefix: "mod-parts/" }).ok).toBe(false);
  });

  it("反斜杠路径归一化（Windows 生成的清单）", () => {
    const r = normalizeListing([{ Path: "u1\\a.glb" }], { bucket: "b", prefix: "mod-parts/" });
    expect(r.entries[0].key).toBe("mod-parts/u1/a.glb");
  });
});
