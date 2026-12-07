/**
 * 图片缩略图档位回归（2026-12-07 首屏性能批）。
 *
 * 实测根因：PocketBase 0.40 对 webp 原件生成 `?thumb=640x0` 时重新编码成 PNG——
 * 780×1688 / 51KB 的 webp 变成 640×1385 / 232KB（4.5×），1080x0 更是 487KB。
 * 首页 6 张卡因此多拉约 1.1MB。修复语义：webp/gif 源文件回退原图直链，
 * JPEG/PNG 仍用配置缩略档。本测试锁住这个分派，避免以后又被"优化"回去。
 */
import { describe, expect, it } from "vitest";
import { derivePhotoList, derivePhotoUrl } from "../../src/lib/api/core/media";
import type { Row } from "../../src/lib/api/core/records";

const rowWith = (photo: string): Row => ({ id: "rec1", collectionId: "col1", photo });

const thumbOf = (url: string) => {
  try {
    return new URL(url).searchParams.get("thumb");
  } catch {
    return null;
  }
};

describe("图片缩略图档位", () => {
  it("webp 源文件不带 thumb（原图更小，PB 的 webp 缩略会变 PNG）", () => {
    const url = derivePhotoUrl(rowWith("cover.webp"), "640x0");
    expect(url).toContain("/api/files/");
    expect(thumbOf(url)).toBeNull();
  });

  it("gif 源文件不带 thumb（保留动图且避免 PNG 膨胀）", () => {
    expect(thumbOf(derivePhotoUrl(rowWith("anim.gif"), "640x0"))).toBeNull();
  });

  it("jpeg / png 仍走配置缩略档", () => {
    expect(thumbOf(derivePhotoUrl(rowWith("photo.jpg"), "640x0"))).toBe("640x0");
    expect(thumbOf(derivePhotoUrl(rowWith("shot.png"), "1080x0"))).toBe("1080x0");
  });

  it("derivePhotoList：webp 的列表/大图/原图三档都指向原图", () => {
    const [photo] = derivePhotoList(rowWith("cover.webp"));
    expect(photo.filename).toBe("cover.webp");
    expect(thumbOf(photo.url)).toBeNull();
    expect(thumbOf(photo.urlLg)).toBeNull();
    expect(photo.url).toBe(photo.urlFull);
  });

  it("derivePhotoList：jpeg 保持 640x0 / 1080x0 / 原图三档", () => {
    const [photo] = derivePhotoList(rowWith("photo.jpg"));
    expect(thumbOf(photo.url)).toBe("640x0");
    expect(thumbOf(photo.urlLg)).toBe("1080x0");
    expect(thumbOf(photo.urlFull)).toBeNull();
  });

  it("无图行返回空串/空数组（封面回落渐变，不抛错）", () => {
    expect(derivePhotoUrl({ id: "r", collectionId: "c" }, "640x0")).toBe("");
    expect(derivePhotoList({ id: "r", collectionId: "c" })).toEqual([]);
  });
});
