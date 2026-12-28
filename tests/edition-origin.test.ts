import { afterEach, expect, it, vi } from "vitest";
import { businessApi } from "@/lib/edition/business";

afterEach(() => vi.unstubAllEnvs());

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
