import { afterEach, describe, expect, it, vi } from "vitest";

import { consumeQuota, reportUsage } from "@/lib/agent/quota";

type Call = { url: string; body: Record<string, unknown>; headers: Record<string, string> };

function stubFetch(response: { status: number; json?: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { body?: string; headers?: Record<string, string> }) => {
    calls.push({
      url: String(url),
      body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {},
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      json: async () => response.json ?? null,
    };
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("额度接口接线", () => {
  it("consume 带上用户 Bearer，并回传剩余次数", async () => {
    const calls = stubFetch({ status: 200, json: { ok: true, remaining: 7 } });
    await expect(consumeQuota("tok_a")).resolves.toEqual({ kind: "ok", remaining: 7 });
    expect(calls[0].body).toEqual({ action: "consume" });
    expect(calls[0].headers.Authorization).toBe("Bearer tok_a");
    expect(calls[0].url).toContain("/api/lemo/agent/usage");
  });

  it("429/500 额度服务异常按 unreachable 处理，不误报额度用完", async () => {
    stubFetch({ status: 503 });
    await expect(consumeQuota("tok_a")).resolves.toEqual({ kind: "unreachable" });
  });

  it("400 带服务端文案时透传", async () => {
    stubFetch({ status: 400, json: { error: "今日全站额度已用完，明天再来" } });
    await expect(consumeQuota("tok_a")).resolves.toEqual({
      kind: "quota",
      message: "今日全站额度已用完，明天再来",
    });
  });

  it("reportUsage 把 status 与首 token 用时一起上报，失败请求也记", () => {
    const calls = stubFetch({ status: 200 });
    reportUsage("tok_a", { input: 120, output: 0, status: "error", firstTokenMs: 1500 });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({
      action: "tokens",
      input: 120,
      output: 0,
      status: "error",
      firstTokenMs: 1500,
    });
    expect(calls[0].headers.Authorization).toBe("Bearer tok_a");
  });
});
