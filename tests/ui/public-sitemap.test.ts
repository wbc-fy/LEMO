import { afterEach, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";

const index = vi.hoisted(() => ({ modPartsIndex: true }));
vi.mock("@/lib/config", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/config")>(), featureFlags: index }));
vi.mock("@/lib/api", () => ({ listModPartsPage: async () => ({
  parts: [{ id:"public", authorHandle:"maker" }], totalPages:1,
}) }));

it.each([true, false])("公开资料库始终可发现，改件目录和作品遵守同一开关 %s", async enabled => {
  index.modPartsIndex = enabled;
  const paths = (await sitemap()).map(entry => new URL(entry.url).pathname);
  expect(paths).toContain("/kits");
  expect(paths.includes("/mod-parts")).toBe(enabled);
  expect(paths.includes("/mod-parts/public")).toBe(enabled);
  expect(paths).not.toContain("/cabinet");
});

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it.each([
  ["legacy", "1", "pocketbase", "net"],
  ["legacy", "0", "pocketbase", "com"],
  ["cn", "1", "pocketbase", "com"],
  ["international", "0", "pocketbase", "com"],
  ["legacy", "1", "mock", "com"],
])("构建 %s/%s/%s 的公开链接与更新包仅使用本站域名 %s", async (edition, shared, backend, suffix) => {
  vi.doUnmock("@/lib/config");
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", edition);
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", shared);
  vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", backend);
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "https://wrong.example");
  const { publicUrl } = await import("@/lib/config");
  const { default: map } = await import("@/app/sitemap");
  const { default: robots } = await import("@/app/robots");
  const { parseRelease } = await import("@/lib/appVersion");
  const origin = "https://lemo67." + suffix;
  expect(robots().sitemap).toBe(origin + "/sitemap.xml");
  expect((await map()).map(entry => entry.url)).toEqual(
    ["/", "/build", "/kits", "/mod-parts", "/mod-parts/public", "/u/maker"].map(path => origin + path));
  for (const path of ["/u/maker/cabinet", "/u/maker/collectibles/a%2Fb", "/apple-touch-icon.png"]) {
    expect(publicUrl(path)).toBe(origin + path);
  }
  const media = "https://api.lemo67.com/api/files/owned_models/item/cover.jpg?thumb=640x0";
  expect(publicUrl(media)).toBe(media);
  const release = (updateUrl: string) => parseRelease({ latestVersionCode: 1, latestVersionName:"1", updateUrl }).url;
  expect(release(origin + "/download")).toBe(origin + "/download");
  for (const url of ["https://lemo67." + (suffix === "net" ? "com" : "net") + "/download", origin + ".evil.example/download"]) {
    if (suffix === "net") expect(() => release(url)).toThrow("本站暂未提供更新包");
    else expect(release(url)).toBe("");
  }
});
