import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("完整站改件编号不能用于工具端的展柜反查", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "legacy");
  vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", "pocketbase");
  vi.stubEnv("NEXT_PUBLIC_POCKETBASE_URL", "https://api.full.example");
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL", "https://api.tool.example");
  vi.stubEnv("NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN", "https://tool.example");
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "https://full.example");
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { taggedModels } = await import("@/lib/api/tagHub");
  expect(await taggedModels({ kind:"part", value:"part_in_full_site" },1)).toEqual({total:0,items:[]});
  expect(request).not.toHaveBeenCalled();
});
