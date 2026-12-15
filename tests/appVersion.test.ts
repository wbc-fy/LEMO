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
