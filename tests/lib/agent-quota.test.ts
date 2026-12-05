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
  it("consume 带上用户 Bearer 与 requestId，并回传剩余次数", async () => {
    const calls = stubFetch({ status: 200, json: { ok: true, remaining: 7, duplicate: false } });
    await expect(consumeQuota("tok_a", "req-abcdefgh")).resolves.toEqual({ kind: "ok", remaining: 7, duplicate: false });
    expect(calls[0].body).toEqual({ action: "consume", requestId: "req-abcdefgh" });
    expect(calls[0].headers.Authorization).toBe("Bearer tok_a");
    expect(calls[0].url).toContain("/api/lemo/agent/usage");
  });

  it("重复 consume 的 duplicate 标记原样透传", async () => {
    stubFetch({ status: 200, json: { ok: true, remaining: 5, duplicate: true } });
    await expect(consumeQuota("tok_a", "req-abcdefgh")).resolves.toEqual({
      kind: "ok",
      remaining: 5,
      duplicate: true,
    });
  });

  it("429/500 额度服务异常按 unreachable 处理，不误报额度用完", async () => {
    stubFetch({ status: 503 });
    await expect(consumeQuota("tok_a", "req-abcdefgh")).resolves.toEqual({ kind: "unreachable" });
  });

  it("400 带服务端文案时透传", async () => {
    stubFetch({ status: 400, json: { error: "今日全站额度已用完，明天再来" } });
    await expect(consumeQuota("tok_a", "req-abcdefgh")).resolves.toEqual({
      kind: "quota",
      message: "今日全站额度已用完，明天再来",
    });
  });

  it("200 但结构不完整（缺 duplicate / 缺 ok / 缺 remaining）→ 一律 unreachable", async () => {
    for (const json of [
      { ok: true, remaining: 7 },
      { remaining: 7, duplicate: false },
      { ok: true, ok2: true, duplicate: false },
      { ok: true, remaining: "7", duplicate: false },
      { ok: true, remaining: -2, duplicate: false },
      { ok: true, remaining: 1.5, duplicate: false },
      { ok: true, remaining: Number.MAX_SAFE_INTEGER + 1, duplicate: false },
    ]) {
      stubFetch({ status: 200, json });
      await expect(consumeQuota("tok_a", "req-abcdefgh")).resolves.toEqual({ kind: "unreachable" });
      vi.unstubAllGlobals();
    }
  });

  it("200 但 JSON 解析失败 → unreachable（不得继续跑模型）", async () => {
    vi.stubGlobal("fetch", async () => ({
      status: 200,
      ok: true,
      json: async () => {
        throw new Error("invalid json");
      },
    }));
    await expect(consumeQuota("tok_a", "req-abcdefgh")).resolves.toEqual({ kind: "unreachable" });
  });

  it("reportUsage 带上 requestId、status 与首 token 用时，并返回结算结果", async () => {
    const calls = stubFetch({ status: 200 });
    await expect(
      reportUsage("tok_a", "req-abcdefgh", { input: 120, output: 0, status: "error", firstTokenMs: 1500, usageState: "partial" }),
    ).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({
      action: "tokens",
      requestId: "req-abcdefgh",
      input: 120,
      output: 0,
      status: "error",
      firstTokenMs: 1500,
      usageState: "partial",
    });
    expect(calls[0].headers.Authorization).toBe("Bearer tok_a");
  });

  it("结算失败返回 false（调用方只记日志，不影响回答）", async () => {
    stubFetch({ status: 500 });
    await expect(
      reportUsage("tok_a", "req-abcdefgh", { input: 1, output: 1, status: "done" }),
    ).resolves.toBe(false);
  });
});
