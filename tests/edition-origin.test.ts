import { afterEach, expect, it, vi } from "vitest";
import { businessApi } from "@/lib/edition/business";
import { readdirSync, readFileSync } from "node:fs";
import config from "../next.config.mjs";

afterEach(() => vi.unstubAllEnvs());

it("国际网页调用的业务接口均在国内跨域清单内，旧站和未知来源不开通", async () => {
  const paths = new Set<string>();
  for (const entry of readdirSync("src", { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    const source = readFileSync(entry.parentPath + "/" + entry.name, "utf8");
    for (const match of source.matchAll(/businessApi\(\s*["'`](\/api\/[a-z0-9/-]+)/g)) paths.add(match[1]);
  }
  expect(paths.has("/api/cabinet/photos")).toBe(true);
  const origin = "https://lemo67.net";
  const allowed = async () => (await config.headers!()).filter(rule =>
    rule.headers.some(h => h.key === "Access-Control-Allow-Origin"));
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", origin);
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "cn");
  const rules = await allowed();
  for (const path of paths) {
    const headers = rules.find(r => r.source === path)?.headers;
    expect(headers, path).toContainEqual({ key: "Access-Control-Allow-Origin", value: origin });
    expect(headers, path).toContainEqual({ key: "Access-Control-Allow-Headers", value: expect.stringContaining("Authorization") });
  }
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "legacy");
  expect(await allowed()).toEqual([]);
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "cn");
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", origin + ".invalid");
  expect(await allowed()).toEqual([]);
});

it("国际版的展柜、搜索、改件和小乐直接访问原站，社区路径不能套用", () => {
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "international");
  for (const path of ["/api/cabinet/photos", "/api/search/kits?catalog=1", "/api/mod-parts/play-url", "/api/agent/chat"]) {
    expect(businessApi(path)).toBe("https://lemo67.com" + path);
  }
  expect(() => businessApi("/v1/messages")).toThrow();
  expect(() => businessApi("//other.invalid/api/cabinet/photos")).toThrow();
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "cn");
  expect(businessApi("/api/cabinet/photos")).toBe("/api/cabinet/photos");
});
