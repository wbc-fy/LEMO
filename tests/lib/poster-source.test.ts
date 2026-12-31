import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { load } from "@/features/cabinet/posterCanvas";

const authStore = vi.hoisted(() => ({ token: "session-a" }));
vi.mock("@/lib/pocketbase", () => ({
  toolPb: () => ({ authStore }), toolToken: () => authStore.token,
  pb: () => ({ authStore, buildURL: (path: string) => "https://lemo67.com" + path }),
}));
vi.mock("@/lib/api/core/site-routing", async original => ({
  ...await original<typeof import("@/lib/api/core/site-routing")>(),
  get sharedAccount() { return process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1"; },
  configuredRoutes: () => process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1" ? { web: { tools: "https://lemo67.com" } } : null,
}));
const stable = "/api/cabinet/photos?id=0123456789abcdefghijklmnopqr&edge=";
const signed = "https://photos.example.invalid/1440.jpg?auth_key=test";
const fetcher = vi.fn(async () => Response.json({ url: signed }));
const decode = vi.fn(async () => {});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
  const location = new URL("https://lemo67.net/cabinet");
  vi.stubGlobal("location", location);
  vi.stubGlobal("window", { location });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("Image", class {
    decode = decode;
    removeAttribute() {}
  });
});

afterEach(() => {
  authStore.token = "session-a";
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([480, 1440, 2560])("国际版画布在原站换签后匿名解码 %i 档照片", async edge => {
  const img = await load(stable + edge);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("https://lemo67.com" + stable + edge + "&preview=1",
    expect.objectContaining({
      headers: { Authorization: "session-a" }, credentials: "omit", redirect: "error", cache: "no-store",
    }));
  expect(img).toMatchObject({ src: signed, crossOrigin: "anonymous" });
  expect(decode).toHaveBeenCalledTimes(1);
});

it.each(["cn", "legacy"])("%s 公开图仍按原地址加载，受限图单独换签", async edition => {
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "0");
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", edition);
  vi.stubGlobal("location", new URL("https://lemo67.com"));
  expect((await load(stable + 480)).src).toBe("https://lemo67.com" + stable + 480);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await load(stable + "480#lemo-review")).src).toBe(signed);
  expect(fetcher).toHaveBeenCalledWith(stable + "480&preview=1", expect.anything());
});

it("直链和本地图片不传登录凭据，伪造的受限地址不能换签", async () => {
  for (const url of [signed, "blob:https://lemo67.net/test"]) expect((await load(url)).src).toBe(url);
  await expect(load(stable + "480&extra=1")).rejects.toThrow();
  await expect(load("https://other.invalid" + stable + "480#lemo-review")).rejects.toThrow();
  authStore.token = "";
  await expect(load(stable + "1440#lemo-review")).rejects.toThrow("请先登录");
  expect(fetcher).not.toHaveBeenCalled();
});

it("国际站游客分享公开藏品时不带凭据，原站拒绝时不尝试绕行", async () => {
  authStore.token = "";
  expect((await load(stable + 1440)).src).toBe(signed);
  expect(fetcher).toHaveBeenCalledWith("https://lemo67.com" + stable + "1440&preview=1",
    expect.objectContaining({ headers: {}, credentials: "omit", redirect: "error" }));
  fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(load(stable + 1440)).rejects.toThrow();
  expect(decode).toHaveBeenCalledTimes(1);
});

it("取消或切换账号后不返回正在解码的上一张图片", async () => {
  const controller = new AbortController();
  decode.mockImplementationOnce(async () => controller.abort());
  await expect(load(stable + 480, controller.signal)).rejects.toThrow();
  await expect(load(stable + 480, controller.signal)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  decode.mockImplementationOnce(async () => { authStore.token = "session-b"; });
  await expect(load(stable + 1440)).rejects.toThrow("账号已切换");
});
