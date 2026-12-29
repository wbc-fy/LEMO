// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("SSR 只用本站内网读帖子，型号文件与缩略图只跳到工具站的公开路径", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "legacy");
  vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", "pocketbase");
  vi.stubEnv("NEXT_PUBLIC_POCKETBASE_URL", "https://api.full.example");
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL", "https://api.tool.example");
  vi.stubEnv("NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN", "https://tool.example");
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "https://full.example");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pocketbase:8090/");
  const { createSiteClients } = await import("@/lib/api/core/site-client");
  const { site, tools } = createSiteClients();
  expect(site.baseUrl).toBe("http://pocketbase:8090");
  expect(() => site.beforeSend!("http://pocketbase:8090/api/collections/posts/records", {})).not.toThrow();
  expect(() => site.beforeSend!("https://api.tool.example/api/collections/posts/records", {})).toThrow();
  expect(tools.baseUrl).toBe("https://api.tool.example");
  const { GET } = await import("@/app/api/kit-covers/[file]/route");
  const read = (file: string, headers?: HeadersInit) => GET(new Request("https://full.example/?q=private", { headers }),
    { params: Promise.resolve({ file }) });
  const prefix = "gallerykit00001-" + "a".repeat(20);
  for (const file of [prefix + ".jpg", prefix + "-thumb.webp"]) {
    const response = await read(file);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://tool.example/api/kit-covers/" + file);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect((await read(file, { Authorization:"Bearer test" })).status).toBe(404);
  }
  expect((await read("../test")).status).toBe(404);
});
