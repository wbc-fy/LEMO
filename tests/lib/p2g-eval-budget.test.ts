import { afterEach, describe, expect, it, vi } from "vitest";

import {
  consumeProviderCallBudget,
  providerBudgetState,
  resetProviderBudget,
} from "../../src/lib/agent/eval-budget";
import { zhipuProvider } from "../../src/lib/agent/providers/zhipu";

/**
 * S1：评测专用 Provider HTTP 调用预算。
 *
 * 核心断言：**预算为 N 时，第 N+1 次调用必须在发出前被拦截**（fetch 不被调用）。
 * 以及：未设置预算时完全不改变原有行为。
 */

const ORIGINAL = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL);
  resetProviderBudget();
  vi.restoreAllMocks();
});

function setBudget(limit: string | undefined) {
  if (limit === undefined) delete process.env.LEMO_AI_EVAL_CALL_BUDGET;
  else process.env.LEMO_AI_EVAL_CALL_BUDGET = limit;
  resetProviderBudget();
}

function sseResponse(): Response {
  const encoder = new TextEncoder();
  const body = `data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"choices":[{"delta":{}}],"usage":{"prompt_tokens":1,"completion_tokens":1}}\n\ndata: [DONE]\n\n`;
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
}

async function drain(provider: typeof zhipuProvider) {
  const request = { messages: [{ role: "user" as const, content: "hi" }], tools: [] };
  for await (const _event of provider.complete(request as never, new AbortController().signal)) {
    /* 消费到底 */
  }
}

describe("S1 Provider 调用预算", () => {
  it("未设置预算 → 永远放行，行为不变", () => {
    setBudget(undefined);
    for (let i = 0; i < 5; i += 1) expect(consumeProviderCallBudget().ok).toBe(true);
    expect(providerBudgetState().enabled).toBe(false);
  });

  it("预算为 N：前 N 次放行，第 N+1 次在扣减前被拒绝", () => {
    setBudget("2");
    expect(consumeProviderCallBudget()).toMatchObject({ ok: true, used: 1 });
    expect(consumeProviderCallBudget()).toMatchObject({ ok: true, used: 2 });
    expect(consumeProviderCallBudget()).toMatchObject({ ok: false, used: 2, limit: 2 });
    /* 再次调用仍然拒绝，且不会把 used 涨过上限 */
    expect(consumeProviderCallBudget()).toMatchObject({ ok: false, used: 2 });
    expect(providerBudgetState()).toMatchObject({ enabled: true, limit: 2, used: 2, remaining: 0, blocked: 2 });
  });

  it("Provider 层：预算 1 时第 2 次 complete 在发请求前抛错，fetch 只被调用 1 次", async () => {
    setBudget("1");
    process.env.LEMO_AI_API_KEY = "test-key-0123456789abcdef";
    process.env.LEMO_AI_FALLBACK_MODEL = "";
    process.env.LEMO_AI_MODEL = "glm-4.7-flash";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => sseResponse());

    await drain(zhipuProvider);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await expect(drain(zhipuProvider)).rejects.toThrow(/评测调用预算已用尽/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(providerBudgetState()).toMatchObject({ used: 1, blocked: 1 });
  });

  it("回落也计入预算：预算 1 + 主模型 429 时，回落调用被拦截", async () => {
    setBudget("1");
    process.env.LEMO_AI_API_KEY = "test-key-0123456789abcdef";
    process.env.LEMO_AI_MODEL = "glm-4.7-flash";
    process.env.LEMO_AI_FALLBACK_MODEL = "glm-4-flash-250414";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("busy", { status: 429 }));

    await expect(drain(zhipuProvider)).rejects.toThrow(/评测调用预算已用尽/);
    /* 主模型 1 次已用尽，回落必须一次都不发 */
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(providerBudgetState()).toMatchObject({ used: 1, blocked: 1 });
  });

  it("智谱复用传输层时仍按模型设置思考参数，回落不携带图片、JSON 格式或缓存统计", async () => {
    setBudget("2");
    process.env.LEMO_AI_API_KEY = "test-key";
    process.env.LEMO_AI_BASE_URL = "https://example.invalid/api/";
    process.env.LEMO_AI_MODEL = "glm-4.7-flash";
    process.env.LEMO_AI_FALLBACK_MODEL = "glm-4-flash-250414";
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("busy", { status: 429 }))
      .mockResolvedValue(new Response(
        'data: {"usage":{"prompt_tokens":2,"completion_tokens":1,"prompt_cache_hit_tokens":2}}\n\ndata: [DONE]\n\n',
      ));
    const events = [];
    for await (const event of zhipuProvider.complete({
      json: true,
      tools: [],
      messages: [
        { role: "user", content: "问题", image: "data:image/jpeg;base64,dGVzdA==" },
        { role: "tool", content: "工具结果", toolCallId: "call-1" },
      ],
    }, new AbortController().signal)) events.push(event);
    const bodies = fetchSpy.mock.calls.map(([url, init]) => {
      expect(url).toBe("https://example.invalid/api/chat/completions");
      const body = JSON.parse(String(init?.body));
      expect(body).not.toHaveProperty("response_format");
      expect(body.messages).toEqual([
        { role: "user", content: "问题" },
        { role: "tool", content: "工具结果", tool_call_id: "call-1" },
      ]);
      return body;
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ model: "glm-4.7-flash", thinking: { type: "disabled" } });
    expect(bodies[1].model).toBe("glm-4-flash-250414");
    expect(bodies[1]).not.toHaveProperty("thinking");
    expect(events[0]).toEqual({ kind: "usage", input: 2, output: 1 });
    expect(events.at(-1)).toEqual({ kind: "finish" });
    expect(providerBudgetState()).toMatchObject({ used: 2, remaining: 0 });
  });
});
