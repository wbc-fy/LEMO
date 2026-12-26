import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import manifest from "../src/app/manifest";
import { guide, safeRoute } from "../src/features/pwa/platform";
import { clearPhotos, shellCache, staticResource } from "../src/features/pwa/storage";

const site = "https://lemo.test";
const cdn = "https://static.lemo.test";
const chunk = "/_next/static/chunks/app-b1.js";

test("安装清单使用实际的入柜深链，普通与自适应图标大小符合声明", () => {
  const app = manifest();
  expect(app.display).toBe("standalone");
  expect(app.shortcuts?.map(s => s.url)).toEqual(["/cabinet", "/cabinet#add", "/kits"]);
  for (const icon of app.icons!) {
    const png = readFileSync("public" + icon.src);
    expect(png.readUInt32BE(16) + "x" + png.readUInt32BE(20)).toBe(icon.sizes);
  }
});

test("内置浏览器、平板、安卓和桌面的安装引导分开，编辑页不主动更新", () => {
  expect(guide("Android MicroMessenger", 1).title).toContain("浏览器");
  expect(guide("Macintosh", 5).title).toBe(guide("iPhone", 1).title);
  expect(guide("Android", 1).title).toContain("手机");
  expect(guide("Macintosh", 0).title).toContain("电脑");
  for (const path of ["/build/1", "/cabinet", "/publish", "/messages/1", "/me/edit"]) expect(safeRoute(path)).toBe(false);
});

test("缓存仅接收本站及配置域的静态依赖，拒绝仿冒域和带凭据的 URL", () => {
  expect(staticResource(chunk, site, cdn)).toBe(site + chunk);
  expect(staticResource(cdn + chunk, site, cdn)).toBe(cdn + chunk);
  for (const path of [cdn + ".example" + chunk, "https://a@static.lemo.test" + chunk, "/api/me.js",
    "/_next/static/photo.png", chunk + "?token=1", "/cabinet", "/_next/static/x.hot-update.js"]) {
    expect(staticResource(path, site, cdn)).toBeUndefined();
  }
});

test("清理只删除当前账号的图片副本", async () => {
  const remove = vi.fn();
  vi.stubGlobal("caches", { delete: remove });
  try {
    await clearPhotos("");
    await clearPhotos("test-user");
    expect(remove.mock.calls).toEqual([["lemo-cabinet-images-v1-test-user"]]);
  } finally { vi.unstubAllGlobals(); }
});

function worker(status?: number) {
  const handlers: Record<string, (event: object) => void> = {};
  const match = vi.fn((path: string, { cacheName }: { cacheName: string }) => {
    if (cacheName === shellCache && path === "/cabinet") return new Response("cabinet");
    if (path === "/pwa/offline.html") return new Response("offline");
    return undefined;
  });
  runInNewContext(readFileSync("public/lemo-push.js", "utf8"), {
    self: { location: new URL(site), addEventListener(type: string, fn: typeof handlers[string]) { handlers[type] = fn; } },
    caches: { match }, fetch: async () => { if (!status) throw Error("断网"); return new Response("", { status }); },
    URL, Response, AbortController, setTimeout, clearTimeout,
  });
  return async (path: string, mode = "navigate", method = "GET") => {
    let response: Promise<Response> | undefined;
    handlers.fetch({
      request: { url: site + path, headers: new Headers(), method, mode },
      respondWith(result: Promise<Response>) { response = result; },
    });
    return response;
  };
}

test("断网首页进入展柜，其他深链有兜底，接口、RSC、写请求不拦截", async () => {
  const request = worker();
  expect((await request("/"))?.headers.get("location")).toBe(site + "/cabinet");
  expect(await (await request("/cabinet"))?.text()).toBe("cabinet");
  expect(await (await request("/me"))?.text()).toBe("offline");
  expect(await request("/api/user")).toBeUndefined();
  expect(await request("/me?_rsc=abc", "cors")).toBeUndefined();
  expect(await request("/post", "navigate", "POST")).toBeUndefined();
  for (const code of [401, 403, 404]) expect((await worker(code)("/cabinet"))?.status).toBe(code);
  expect(await (await worker(503)("/kits"))?.text()).toBe("offline");
});
