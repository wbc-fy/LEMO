import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it.each([
  ["legacy", "1", "pocketbase", true],
  ["legacy", "0", "pocketbase", false],
  ["legacy", "1", "mock", false],
  ["legacy", "1", "auto", false],
  ["cn", "1", "pocketbase", false],
  ["international", "1", "pocketbase", false],
  ["", "1", "pocketbase", false],
] as const)("原站频道 %s / %s / %s", async (edition, shared, backend, enabled) => {
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", edition);
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", shared);
  vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", backend);
  const { forumEnabled, homeTabs } = await import("@/lib/config");
  const routes = await import("@/lib/api/core/site-routing");
  expect(routes.toolsOnly).toBe(edition === "cn" && shared === "1");
  if (!enabled && !routes.toolsOnly && shared === "1") expect(routes.configuredRoutes).toThrow("原站实例配置无效");
  else if (!enabled) expect(routes.configuredRoutes()).toBeNull();
  expect(forumEnabled).toBe(enabled);
  expect(homeTabs.map(t => t.label)).toEqual(enabled ? ["发现", "论坛", "资讯", "官方"] : ["发现", "资讯", "官方"]);
});
