import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("完整站匿名目录从工具库读取，改件和带身份的访问保留站点后端", async () => {
  vi.resetModules();
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://127.0.0.1:18090/");
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
  vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", "pocketbase");
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "legacy");
  vi.stubEnv("NEXT_PUBLIC_POCKETBASE_URL", "http://127.0.0.1:18090");
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL", "http://127.0.0.1:18091");
  vi.stubEnv("NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN", "http://127.0.0.1:13000");
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "http://localhost:13001");
  const { publicBase } = await import("@/lib/kitData/master.server");
  expect(publicBase()).toBe("http://127.0.0.1:18091");
  expect(publicBase("site")).toBe("http://127.0.0.1:18090");
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL", "");
  expect(() => publicBase()).toThrow();
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "");
  vi.resetModules();
  expect((await import("@/lib/kitData/master.server")).publicBase()).toBe("http://127.0.0.1:18090");
});
