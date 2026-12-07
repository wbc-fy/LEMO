/**
 * Alpha 版本清单：站点静态 JSON 是 App 版本检测的唯一输入。
 * 这个测试保证清单存在、字段可解析、URL 不被改成外域/明文。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(readFileSync(join(process.cwd(), "public", "app-version.json"), "utf8")) as {
  latestVersionCode: number;
  latestVersionName: string;
  minSupportedVersionCode: number;
  updateUrl: string;
  feedbackUrl: string;
};

describe("public/app-version.json", () => {
  it("版本号是正整数且最低支持版本不超过最新版本", () => {
    expect(Number.isInteger(manifest.latestVersionCode)).toBe(true);
    expect(manifest.latestVersionCode).toBeGreaterThan(0);
    expect(manifest.minSupportedVersionCode).toBeGreaterThan(0);
    expect(manifest.minSupportedVersionCode).toBeLessThanOrEqual(manifest.latestVersionCode);
    expect(manifest.latestVersionName).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("更新与反馈地址只允许 lemo67.com HTTPS", () => {
    for (const url of [manifest.updateUrl, manifest.feedbackUrl]) {
      expect(url.startsWith("https://lemo67.com/")).toBe(true);
    }
  });
});
