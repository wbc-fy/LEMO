import { afterEach, describe, expect, it, vi } from "vitest";

import { readEntryContext } from "@/features/agent/entry";

function withEntry(path: string | null) {
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: () => path,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    },
  } as unknown as Window & typeof globalThis);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("进入 /agent 的入口页上下文", () => {
  it("带对象 id 的页面拆出 modelId", () => {
    withEntry("/build/lm01abcdefghijk");
    expect(readEntryContext()).toEqual({ page: "/build", modelId: "lm01abcdefghijk" });
  });

  it("改件详情同样带 id", () => {
    withEntry("/mod-parts/mp01abcdefghijk");
    expect(readEntryContext()).toEqual({ page: "/mod-parts", modelId: "mp01abcdefghijk" });
  });

  it("id 不像 PB 记录 id 时只保留页面名", () => {
    withEntry("/build/xx");
    expect(readEntryContext()).toEqual({ page: "/build" });
  });

  it("首页与带查询串的路径归一成顶层路由", () => {
    withEntry("/?tab=new");
    expect(readEntryContext()).toEqual({ page: "/" });
    withEntry("/me/likes?page=2");
    expect(readEntryContext()).toEqual({ page: "/me" });
  });

  it("非站内路径直接丢弃，不把外部 URL 送进服务端", () => {
    withEntry("https://evil.example/build/x");
    expect(readEntryContext()).toBeUndefined();
  });

  it("隐私模式禁止 storage 时退化为无上下文", () => {
    vi.stubGlobal("window", {
      get sessionStorage(): Storage {
        throw new Error("denied");
      },
    } as unknown as Window & typeof globalThis);
    expect(readEntryContext()).toBeUndefined();
  });
});
