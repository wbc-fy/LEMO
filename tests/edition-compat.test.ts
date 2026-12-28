import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { checkInternational, mediaSettings } from "../scripts/check-edition-compat.mjs";

const media = {
  NEXT_PUBLIC_ASSETS_BASE: "https://assets.example.invalid",
  NEXT_PUBLIC_PHOTO_CDN: "https://photos.example.invalid/cabinet",
  NEXT_PUBLIC_PHOTO_UPLOAD: "1",
};
const api = "https://api.lemo67.com";
const hk = "https://lemo67.net";
function services() {
  return {
    web: {
      build: { args: { ...media, NEXT_PUBLIC_LEMO_EDITION: "international", NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: hk,
        NEXT_PUBLIC_LEMO_BACKEND: "pocketbase", NEXT_PUBLIC_POCKETBASE_URL: api, NEXT_PUBLIC_ASSET_PREFIX: "" } },
      environment: { APP_URL: hk, LEMO_PB_SERVER_URL: api },
      ports: [{ host_ip: "127.0.0.1", published: "8788", target: 3000 }],
    },
    community: { environment: { WEB_ORIGIN: "https://lemo67.com", LEMO_COMMUNITY_ORIGIN: hk,
      LEMO_PB_ORIGIN: api, LEMO_BRIDGE_SECRET: "a".repeat(32) },
      ports: [{ host_ip: "127.0.0.1", published: "8787", target: 8787 }] },
  };
}

it("只导出国内三个公开媒体值，配置错误和解析错误不打印输入片段", () => {
  const run = (input: string) => spawnSync(process.execPath, ["scripts/check-edition-compat.mjs", "--media"],
    { input, encoding: "utf8", windowsHide: true });
  const input = (prefix: string) => JSON.stringify({ services: { web: { build: { args: { ...media,
    NEXT_PUBLIC_ASSET_PREFIX: "https://static.example.invalid" } },
    environment: { PHOTO_PREFIX: prefix, PHOTO_CDN_KEY: "private-key" } } } });
  const result = run(input("cabinet"));
  expect(result.status).toBe(0);
  expect(result.stdout.trim().split(/\r?\n/)).toEqual(Object.entries(media).map(([k,v]) => k + "=" + v));
  for (const value of [input("other"), "private-key"]) {
    const failed = run(value);
    expect(failed.status).toBe(1);
    expect(failed.stdout).toBe("");
    expect(failed.stderr).not.toContain("private-key");
  }
  expect(() => mediaSettings({ ...media, NEXT_PUBLIC_PHOTO_CDN: "https://photos.invalid/a?key=test" })).toThrow();
});

it("国际站须复用媒体配置和国内签发端，静态包独立，不接受预演临时解析", () => {
  expect(() => checkInternational(services(), media)).not.toThrow();
  for (const args of [{ NEXT_PUBLIC_PHOTO_UPLOAD: "0" }, { NEXT_PUBLIC_PHOTO_CDN: "" },
    { NEXT_PUBLIC_ASSETS_BASE: "https://other.invalid" }, { NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo67.net" },
    { NEXT_PUBLIC_ASSET_PREFIX: "https://static.lemo67.com" }, { NEXT_PUBLIC_LEMO_EDITION: "legacy" },
    { LEMO_BRIDGE_SECRET: "blocked" }]) {
    const config = services();
    Object.assign(config.web.build.args, args);
    expect(() => checkInternational(config, media)).toThrow();
  }
  for (const hosts of [["api.lemo67.com=127.0.0.1"], { "api.lemo67.com": "127.0.0.1" }]) {
    const config = services();
    Object.assign(config.community, { extra_hosts: hosts });
    expect(() => checkInternational(config, media)).toThrow("extra_hosts");
  }
  const config = services();
  config.web.ports[0].host_ip = "0.0.0.0";
  expect(() => checkInternational(config, media)).toThrow("回环");
});
