import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Client from "@alicloud/openapi-core";
import { GET } from "@/app/api/cabinet/photos/route";
import { POST } from "@/app/api/cabinet/photos/purge/route";
import { signTypeA } from "@/lib/modDelivery";
import { derivePhotoList } from "@/lib/api/core/media";

const id = "0123456789abcdefghijklmnopqr";
const base = "https://photos.example.invalid/cabinet";
const key = "ExamplePrimary123";
const request = (edge = "2560") => new Request("http://localhost/api/cabinet/photos?id=" + id + "&edge=" + edge);
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_PHOTO_CDN", base);
  vi.stubEnv("PHOTO_CDN_KEY", key);
  vi.stubEnv("PHOTO_PREFIX", "cabinet");
  vi.stubEnv("PHOTO_INTERNAL_KEY", "test-internal");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://localhost");
  vi.stubEnv("PHOTO_AK", "test");
  vi.stubEnv("PHOTO_SK", "example");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("页面仅保留稳定入口，重新加载换签，高清未就绪时取展示图", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1700000000000);
  const pb = vi.fn().mockResolvedValueOnce(Response.json({ hd: false })).mockResolvedValueOnce(Response.json({ hd: true }));
  vi.stubGlobal("fetch", pb);
  const photos = derivePhotoList({ id: "example", cloudPhotos: id });
  expect(photos[0].urlFull).toBe(new URL(request().url).pathname + new URL(request().url).search);
  const res = await GET(request());
  expect(res.status).toBe(307);
  expect(res.headers.get("cache-control")).toContain("no-store");
  const path = "/cabinet/" + id + "/1440.jpg";
  expect(res.headers.get("location")).toBe(base + "/" + id + "/1440.jpg?auth_key=" + signTypeA(path, key, 1700000000));
  vi.advanceTimersByTime(1801000);
  expect((await GET(request())).headers.get("location")).toContain("/2560.jpg?auth_key=1700001801-");
  expect(pb).toHaveBeenCalledTimes(2);
});

it("游客画布只有在原站确认照片公开可读后才取得签名，拒绝时不返回地址", async () => {
  const pb = vi.fn().mockResolvedValueOnce(Response.json({ hd: false }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", pb);
  const preview = new Request(request().url + "&preview=1");
  const res = await GET(preview);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect((await res.json()).url).toContain(base + "/" + id + "/1440.jpg?auth_key=");
  expect(pb.mock.calls[0][1].headers.Authorization).toBe("");
  const denied = await GET(preview);
  expect(denied.status).toBe(404);
  expect(denied.headers.has("location")).toBe(false);
  expect(await denied.text()).toBe("");
  expect(pb).toHaveBeenCalledTimes(2);
});

it("非法档位、解绑、缺密钥和目录不匹配均拒绝签发", async () => {
  const pb = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", pb);
  expect((await GET(request("../other"))).status).toBe(400);
  expect((await GET(request())).status).toBe(404);
  vi.stubEnv("PHOTO_PREFIX", "other");
  expect((await GET(request())).status).toBe(503);
  vi.stubEnv("PHOTO_PREFIX", "cabinet");
  vi.stubEnv("PHOTO_CDN_KEY", "");
  expect((await GET(request())).status).toBe(503);
  expect(pb).toHaveBeenCalledTimes(1);
});

it("内部任务仅刷新本张照片三条无签名地址，未收到任务号保留重试", async () => {
  const call = vi.spyOn(Client.prototype, "callApi").mockResolvedValueOnce({ body: {} })
    .mockResolvedValueOnce({ body: { RefreshTaskId: "demo" } });
  const purge = (secret: string, object = id) => POST(new Request("http://localhost", {
    method: "POST", headers: { "x-photo-key": secret }, body: JSON.stringify({ action: "delete", id: object }),
  }));
  expect((await purge("wrong")).status).toBe(403);
  expect((await purge("test-internal", "../")).status).toBe(400);
  expect(call).not.toHaveBeenCalled();
  expect((await purge("test-internal")).status).toBe(502);
  expect((await purge("test-internal")).status).toBe(204);
  expect(call.mock.calls[1][0].action).toBe("RefreshObjectCaches");
  expect(call.mock.calls[1][1].body).toEqual({
    ObjectType: "File", ObjectPath: [480,1440,2560].map(n => base + "/" + id + "/" + n + ".jpg").join("\n"),
  });
});
