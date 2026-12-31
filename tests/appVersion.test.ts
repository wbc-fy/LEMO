import { expect, it, vi } from "vitest";
import { androidArtifact } from "../mobile/scripts/release-manifest.mjs";
import globalManifest from "../public/app-version-global.json";
import { installedApp, parseRelease } from "../src/lib/appVersion";
import manifest from "../public/app-version.json";

it("区分安装包与网页，按构建号识别", () => {
  expect(installedApp("Chrome/130 Android")).toBeNull();
  expect(installedApp("wv LemoAndroid/32/0.1.32-dev")).toEqual({ code: 32, name: "0.1.32-dev" });
});
it("损坏的清单不能报告已是最新", () => {
  for (const latestVersionCode of [0, null, "32", -1, 1.2]) {
    expect(() => parseRelease({ ...manifest, latestVersionCode })).toThrow();
  }
});
it("帮助页和外部链接不作为升级入口", () => {
  for (const updateUrl of ["https://lemo67.com/help", "javascript:alert(1)", "https://lemo67.com.evil.org/", "http://lemo67.com/"]) {
    expect(parseRelease({ ...manifest, updateUrl }).url).toBe("");
  }
  const updateUrl = "https://lemo67.com/download";
  expect(parseRelease({ ...manifest, updateUrl }).url).toBe(updateUrl);
});

it("校验最低支持版本，更新说明仅展示面向用户的短文本", () => {
  expect(() => parseRelease({ ...manifest, minSupportedVersionCode: 999999 })).toThrow();
  expect(parseRelease({ ...manifest, highlights: undefined }).changes).toEqual([]);
  expect(parseRelease({ ...manifest, highlights: [null, "", "改进浏览体验", "x".repeat(101)] }).changes)
    .toEqual(["改进浏览体验"]);
});

it("官网更新链接对应当前 Android 安装包，旧版仍可使用", () => {
  const release = parseRelease(manifest);
  expect(release.url).toBe(`https://lemo67.com/downloads/lemo-${release.name}.apk`);
  expect(release.code).toBeGreaterThan(32);
  expect(release.minimum).toBeLessThanOrEqual(32);
  expect(release.changes.length).toBeGreaterThan(0);
});

it.each(["cn", "global"])("签名制品与 %s 网页检查使用相同清单、构建号和本站下载路径", async target => {
  const global = target === "global";
  const origin = global ? "https://lemo67.net/" : "https://lemo67.com/";
  const file = global ? "app-version-global.json" : "app-version.json";
  const code = Math.max(manifest.latestVersionCode, Number(Reflect.get(globalManifest, "latestVersionCode")) || 0) + 1;
  const name = "0.1." + code;
  const release = androidArtifact(target, code, name, (path: string) => {
    expect(path).toBe(file);
    return global ? globalManifest : manifest;
  });
  vi.resetModules();
  try {
    vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", global ? "legacy" : "cn");
    vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
    vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", "pocketbase");
    const client = await import("../src/lib/appVersion");
    expect(client.releasePath).toBe("/" + file);
    expect(release.file).toBe(file);
    expect(release.manifest.feedbackUrl).toBe(origin + "help");
    expect(client.parseRelease(release.manifest)).toMatchObject({
      code, name, url: origin + release.apk, changes: [expect.stringContaining(name)],
    });
    expect(() => client.parseRelease({ ...release.manifest, target: global ? "cn" : "global" })).toThrow();
    if (global) expect(() => client.parseRelease(manifest)).toThrow();
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

it("拒绝错误站点、降级版本、非法文件名，首次安装不借用国内版本", () => {
  expect(() => parseRelease({ available: false })).toThrow();
  for (const target of ["", "mock"]) expect(() => androidArtifact(target, 99, "0.1.99", () => manifest)).toThrow();
  for (const code of [0, 1, manifest.latestVersionCode, 2100000001, NaN])
    expect(() => androidArtifact("cn", code, "1.2.3", () => manifest)).toThrow();
  expect(() => androidArtifact("global", 1, "../evil", () => ({ available: false }))).toThrow();
  expect(androidArtifact("global", 1, "0.1.1", () => ({ available: false })).manifest.latestVersionCode).toBe(1);
});
