import { expect, it } from "vitest";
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
