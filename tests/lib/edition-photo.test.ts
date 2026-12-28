import { afterEach, expect, it, vi } from "vitest";
import { derivePhotoList } from "@/lib/api/core/media";
import { resolvePicture } from "@/lib/api/privatePictures";

const authStore = vi.hoisted(() => ({ token: "session-a" }));
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ authStore }) }));
const id = "0123456789abcdefghijklmnopqr";
const photo = "/api/cabinet/photos?id=" + id + "&edge=480";
const signed = "https://photos.example.invalid/cabinet/" + id + "/480.jpg?auth_key=test";
afterEach(() => {
  authStore.token = "session-a";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("未注入照片 CDN 或关闭直传时仍从原站读取三档云图，过滤非法文件标记", () => {
  vi.stubEnv("NEXT_PUBLIC_PHOTO_CDN", "");
  vi.stubEnv("NEXT_PUBLIC_PHOTO_UPLOAD", "0");
  const row = { id: "example", cloudPhotos: id + "+,invalid", isPublic: true };
  expect(derivePhotoList(row)).toEqual([{
    filename: "oss:" + id, url: photo, urlLg: photo.replace("480","1440"), urlFull: photo.replace("480","2560"),
  }]);
  expect(derivePhotoList(row, "effectPhotos")).toEqual([]);
});

it.each(["international", "cn", "legacy"])("%s 受限云图只向可信原站换签且不跟随跳转", async edition => {
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", edition);
  vi.stubEnv("NEXT_PUBLIC_PHOTO_CDN", "");
  const fetcher = vi.fn(async () => Response.json({ url: signed }));
  vi.stubGlobal("fetch", fetcher);
  const [item] = derivePhotoList({ id: "example", cloudPhotos: id, isPublic: false });
  expect(item.url).toBe(photo + "#lemo-review");
  expect(await resolvePicture(item.url, new AbortController().signal)).toBe(signed);
  expect(fetcher).toHaveBeenCalledWith(
    (edition === "international" ? "https://lemo67.com" : "") + photo + "&preview=1",
    expect.objectContaining({ headers: { Authorization: "session-a" }, cache: "no-store", credentials: "omit", redirect: "error" }),
  );
});

it("换号期间丢弃原会话的签名，未登录不发起请求", async () => {
  const fetcher = vi.fn(async () => {
    authStore.token = "session-b";
    return Response.json({ url: signed });
  });
  vi.stubGlobal("fetch", fetcher);
  const read = () => resolvePicture(photo + "#lemo-review", new AbortController().signal);
  await expect(read()).rejects.toThrow();
  authStore.token = "";
  await expect(read()).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
