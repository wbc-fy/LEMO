import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readBuildSettings, webBuildSettings } from "../../scripts/lib/edition-build.mjs";

it("双版网页构建仅取同名公开配置和两个映射开关，保留国内两类 CDN", () => {
  const result = webBuildSettings([
    "LEMO_EDITION=cn", "LEMO_COMMUNITY_ORIGIN=https://lemo67.net",
    "LEMO_BRIDGE_SECRET=test", "NEXT_PUBLIC_LEMO_DEMO_PASSWORD=test",
    "NEXT_PUBLIC_PHOTO_CDN=https://photos.example.invalid/images",
    "NEXT_PUBLIC_PHOTO_UPLOAD=1", "NEXT_PUBLIC_ASSET_PREFIX=https://static.example.invalid",
    "NEXT_PUBLIC_ASSETS_BASE=https://assets.example.invalid", "__SSH_OK__",
  ].join("\r\n"));
  expect(result).toEqual({
    NEXT_PUBLIC_LEMO_EDITION: "cn", NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: "https://lemo67.net",
    NEXT_PUBLIC_PHOTO_CDN: "https://photos.example.invalid/images",
    NEXT_PUBLIC_PHOTO_UPLOAD: "1", NEXT_PUBLIC_ASSET_PREFIX: "https://static.example.invalid",
    NEXT_PUBLIC_ASSETS_BASE: "https://assets.example.invalid",
  });
  const compose = readFileSync("docker-compose.yml", "utf8");
  const deploy = readFileSync("scripts/deploy.mjs", "utf8");
  const docker = readFileSync("Dockerfile", "utf8");
  for (const key of Object.keys(result)) {
    const source = key.startsWith("NEXT_PUBLIC_LEMO_") ? key.slice("NEXT_PUBLIC_".length) : key;
    expect(readBuildSettings).toContain(source);
    expect(compose).toContain(key + ": ${" + source + ":-");
    expect(deploy).toContain(key + "=${pub." + key);
    expect(docker).toContain("ARG " + key + "=");
  }
  expect(readBuildSettings).not.toMatch(/SECRET|PASSWORD|AUTH_KEY/);
  expect(readFileSync("international/compose.yml","utf8")).not.toContain("NEXT_PUBLIC_ASSET_PREFIX:");
});

it("未配置仍用旧站，国内可先限制写入再开入口，错误版本、目标和直传配置均拒绝", () => {
  expect(webBuildSettings("")).toEqual({ NEXT_PUBLIC_LEMO_EDITION: "legacy", NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: "" });
  expect(webBuildSettings("LEMO_EDITION=cn").NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN).toBe("");
  for (const input of ["LEMO_EDITION=international", "LEMO_EDITION=cn\nLEMO_COMMUNITY_ORIGIN=https://lemo67.net.invalid",
    "LEMO_COMMUNITY_ORIGIN=https://lemo67.net/", "NEXT_PUBLIC_PHOTO_UPLOAD=1"])
    expect(() => webBuildSettings(input)).toThrow();
});
