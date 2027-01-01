import * as routing from "@lemo/api-client/site-routing";
import { expect, it } from "vitest";
import { collectionSide, nextSide, pbSide, siteRoutes } from "../../src/lib/api/core/site-routing";

it("未启用时不解析新配置，启用时必须明确隔离两端", () => {
  expect(siteRoutes(false, "bad")).toBeNull();
  for (const bad of [undefined, "https://site.test/", "http://tools.test", "https://user@tools.test", "https://tools.test/a"]) {
    expect(() => siteRoutes(true, "https://site.test", bad)).toThrow();
  }
  expect(siteRoutes(true, "https://site.test/", "https://tools.test")).toEqual({
    site: "https://site.test", tools: "https://tools.test",
  });
});

it("展柜、模型库和国内账号与站点帖子、改件、互动、订阅分离", () => {
  for (const path of ["collections/owned_models/records", "collections/kits/records/abc", "files/owned_albums/a/a.png",
    "files/token", "lemo/cabinet/showcase?owner=abc", "lemo/cabinet/journal", "collections/users/auth-with-password", "lemo/kit-market"]) {
    expect(pbSide("/api/" + path)).toBe("tools");
  }
  for (const path of ["collections/posts/records", "collections/mod_parts/records/abc", "collections/user_interactions/records",
    "files/posts/a/a.png?thumb=32x32", "files/mod_parts/a/a.webp", "lemo/messages/send", "lemo/messages/read",
    "collections/private_messages/records", "collections/comments/records", "realtime", "lemo/mod-stats"]) {
    expect(pbSide("/api/" + path)).toBe("site");
  }
  for (const side of ["tools", "site"] as const) expect(collectionSide("users", side)).toBe(side);
  for (const side of ["tools", "site"] as const) expect(pbSide("/api/lemo/self-flags", side)).toBe(side);
  expect(pbSide("/api/collections/kit_requests/records")).toBe("site");
  expect(nextSide("/api/kit-tags?q=abc")).toBe("site");
  expect(nextSide("/api/search/kits?q=abc")).toBe("site");
  expect(nextSide("/api/search/kits?catalog=1")).toBe("site");
  expect(nextSide("/api/cabinet/photos?id=abc")).toBe("tools");
  for (const action of ["job-status", "play-url", "upload-ticket"]) expect(nextSide("/api/mod-parts/" + action)).toBe("site");
});

it("换票不能借道带凭证的 SDK，未分类和越界路径一律拒绝", () => {
  for (const path of ["/api/lemo/international/web", "/api/collections/new_table/records", "//evil.test/api/realtime",
    "/api/files/posts/a/..", "/api/collections/../realtime", "/api/collections/%2e%2e/realtime", "/api/realtime#fragment"]) {
    expect(() => pbSide(path)).toThrow();
    expect(() => nextSide(path)).toThrow();
  }
});

it("原站路由与共享包使用同一组归属规则，配置和票据留在应用端", () => {
  expect(Object.keys(routing).sort()).toEqual(["collectionSide", "nextSide", "pbSide", "siteRoutes"]);
  for (const fn of [collectionSide, nextSide, pbSide, siteRoutes]) expect(Object.values(routing)).toContain(fn);
});
