// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { providerCallStats, resetProviderCallStats } from "../../src/lib/agent/provider-stats";
import { resetProviderBudget } from "../../src/lib/agent/eval-budget";
import {
  createDeepSeekProvider,
  deepSeekExtraBody,
  DEEPSEEK_DEFAULT_BASE_URL,
  DEEPSEEK_DEFAULT_MODEL,
  resolveDeepSeekConfig,
} from "../../src/lib/agent/providers/deepseek";
import { resolveProvider, resolveProviderName, resolveAgentProvider } from "../../src/lib/agent/providers";
import { ProviderError, type ProviderEvent } from "../../src/lib/agent/providers/types";

/**
 * DeepSeek 适配器**零费用契约测试**：全部用假 fetch + 假 SSE 流，不访问网络、不读真实密钥。
 *
 * 覆盖（所有者 2026-12-15 迁移要求）：SSE、Function Calling、工具参数累积、Token 统计、
 * 缓存用量、取消/超时、错误处理、thinking 显式关闭、禁止回落。
 */

const ENV_KEYS = [
  "LEMO_AI_API_KEY",
  "LEMO_AI_PROVIDER",
  "LEMO_AI_MODEL",
  "LEMO_AI_BASE_URL",
  "LEMO_AI_FALLBACK_MODEL",
  "LEMO_AI_MAX_OUTPUT_TOKENS",
  "LEMO_AI_EVAL_CALL_BUDGET",
];

const ORIGINAL: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) ORIGINAL[key] = process.env[key];

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (ORIGINAL[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL[key];
  }
}

/** 把若干 SSE 帧拼成 Response（frames 是已序列化好的 data 行内容）。 */
function sseResponse(frames: string[], init: { status?: number; headers?: Record<string, string> } = {}): Response {
  const body = frames.map((f) => `data: ${f}\n\n`).join("");
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  });
  return new Response(stream, {
    status: init.status ?? 200,
    headers: { "Content-Type": "text/event-stream", ...(init.headers ?? {}) },
  });
}

function jsonResponse(status: number, payload: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function collect(gen: AsyncGenerator<ProviderEvent>): Promise<{ events: ProviderEvent[]; error: unknown }> {
  const events: ProviderEvent[] = [];
  try {
    for await (const ev of gen) events.push(ev);
    return { events, error: null };
  } catch (error) {
    return { events, error };
  }
}

const REQ = {
  messages: [
    { role: "system" as const, content: "SYS" },
    { role: "user" as const, content: "问机型" },
  ],
  tools: [
    {
      name: "find_part_fits",
      description: "查适配",
      parameters: { type: "object", properties: { kit: { type: "string" } } },
    },
  ],
};

beforeEach(() => {
  restoreEnv();
  resetProviderCallStats();
  resetProviderBudget();
  process.env.LEMO_AI_API_KEY = "sk-test-deepseek-not-real";
  process.env.LEMO_AI_PROVIDER = "deepseek";
  delete process.env.LEMO_AI_EVAL_CALL_BUDGET;
});

afterEach(() => {
  vi.unstubAllGlobals();
  restoreEnv();
  delete process.env.LEMO_AI_EVAL_CALL_BUDGET;
  resetProviderBudget();
  resetProviderCallStats();
});

describe("DeepSeek 请求契约", () => {
  it("默认地址与模型；请求体显式关闭思考、带 stream_options 与 max_tokens", async () => {
    const calls: { url: string; body: any; headers: any }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
      return sseResponse([JSON.stringify({ choices: [{ delta: { content: "好" } }] }), JSON.stringify({ usage: { prompt_tokens: 10, completion_tokens: 2 } }), "[DONE]"]);
    });

    const provider = createDeepSeekProvider();
    const { events, error } = await collect(provider.complete(REQ, new AbortController().signal));
    expect(error).toBeNull();
    expect(events.some((e) => e.kind === "text")).toBe(true);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${DEEPSEEK_DEFAULT_BASE_URL}/chat/completions`);
    expect(calls[0].body.model).toBe(DEEPSEEK_DEFAULT_MODEL);
    expect(calls[0].body.stream).toBe(true);
    expect(calls[0].body.stream_options).toEqual({ include_usage: true });
    expect(calls[0].body.max_tokens).toBe(2048);
    // 所有者要求：显式 thinking.type=disabled
    expect(calls[0].body.thinking).toEqual({ type: "disabled" });
    expect(calls[0].body.tools).toEqual([
      { type: "function", function: { name: "find_part_fits", description: "查适配", parameters: REQ.tools[0].parameters } },
    ]);
    expect(calls[0].headers.Authorization).toBe("Bearer sk-test-deepseek-not-real");
  });

  it("环境变量覆盖 baseUrl / model / max_tokens，且 fallback 恒为空（禁止自动回落）", () => {
    const config = resolveDeepSeekConfig({
      LEMO_AI_BASE_URL: "https://example.deepseek.test/v1/",
      LEMO_AI_MODEL: "deepseek-flash-2026",
      LEMO_AI_MAX_OUTPUT_TOKENS: "1024",
      LEMO_AI_FALLBACK_MODEL: "some-fallback",
    });
    expect(config.baseUrl).toBe("https://example.deepseek.test/v1/");
    expect(config.model).toBe("deepseek-flash-2026");
    expect(config.maxOutputTokens).toBe(1024);
    expect(config.fallbackModel).toBe("");
  });

  it("历史消息映射：assistant 工具调用与 tool 结果使用 OpenAI 形状", async () => {
    let body: any = null;
    vi.stubGlobal("fetch", async (_url: string, init: any) => {
      body = JSON.parse(init.body);
      return sseResponse([JSON.stringify({ choices: [{ delta: { content: "ok" } }] }), "[DONE]"]);
    });
    const provider = createDeepSeekProvider();
    await collect(
      provider.complete(
        {
          messages: [
            { role: "user", content: "查一下" },
            { role: "assistant", content: "", toolCalls: [{ id: "call_1", name: "find_part_fits", arguments: '{"kit":"x"}' }] },
            { role: "tool", content: '{"status":"ok"}', toolCallId: "call_1" },
          ],
          tools: [],
        },
        new AbortController().signal,
      ),
    );
    expect(body.messages[1]).toEqual({
      role: "assistant",
      content: null,
      tool_calls: [{ id: "call_1", type: "function", function: { name: "find_part_fits", arguments: '{"kit":"x"}' } }],
    });
    expect(body.messages[2]).toEqual({ role: "tool", tool_call_id: "call_1", content: '{"status":"ok"}' });
    // 无工具时不发 tools 字段（undefined 会被 JSON 丢弃）
    expect(body.tools).toBeUndefined();
  });
});

describe("DeepSeek 流式解析", () => {
  it("多帧文本按序产出，结束产生 timing/finish 且 usage 为最后值", async () => {
    vi.stubGlobal("fetch", async () =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { content: "独" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "角兽" } }] }),
        JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 120, completion_tokens: 40 } }),
        "[DONE]",
      ]),
    );
    const provider = createDeepSeekProvider();
    const { events } = await collect(provider.complete(REQ, new AbortController().signal));
    const text = events.filter((e) => e.kind === "text").map((e) => (e as { text: string }).text).join("");
    expect(text).toBe("独角兽");
    const usage = events.find((e) => e.kind === "usage") as { input: number; output: number };
    expect(usage).toMatchObject({ input: 120, output: 40 });
    expect(events.filter((e) => e.kind === "timing")).toHaveLength(1);
    expect(events.at(-1)?.kind).toBe("finish");
  });

  it("工具调用分片累积（name 分片 + arguments 拼接），按 index 排序输出", async () => {
    vi.stubGlobal("fetch", async () =>
      sseResponse([
        JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call_a", function: { name: "find_part_", arguments: '{"kit":' } },
                  { index: 1, id: "call_b", function: { name: "calc_", arguments: '{"scale":' } },
                ],
              },
            },
          ],
        }),
        JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, function: { name: "fits", arguments: '"独角兽"}' } },
                  { index: 1, function: { name: "scale", arguments: '"1/100"}' } },
                ],
              },
            },
          ],
        }),
        JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 50, completion_tokens: 10 } }),
        "[DONE]",
      ]),
    );
    const provider = createDeepSeekProvider();
    const { events } = await collect(provider.complete(REQ, new AbortController().signal));
    const tools = events.filter((e) => e.kind === "tool") as { id: string; name: string; args: string }[];
    expect(tools.map((t) => t.name)).toEqual(["find_part_fits", "calc_scale"]);
    expect(tools[0]).toMatchObject({ id: "call_a", args: '{"kit":"独角兽"}' });
    expect(tools[1]).toMatchObject({ id: "call_b", args: '{"scale":"1/100"}' });
  });

  it("解析缓存用量并累计到统计（命中/未命中）", async () => {
    vi.stubGlobal("fetch", async () =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { content: "hi" } }] }),
        JSON.stringify({
          choices: [{ delta: {} }],
          usage: { prompt_tokens: 300, completion_tokens: 20, prompt_cache_hit_tokens: 200, prompt_cache_miss_tokens: 100 },
        }),
        "[DONE]",
      ]),
    );
    const provider = createDeepSeekProvider();
    const { events } = await collect(provider.complete(REQ, new AbortController().signal));
    const usage = events.find((e) => e.kind === "usage") as { cacheHit?: number; cacheMiss?: number };
    expect(usage.cacheHit).toBe(200);
    expect(usage.cacheMiss).toBe(100);
    const stats = providerCallStats();
    expect(stats.cacheHitTokens).toBe(200);
    expect(stats.cacheMissTokens).toBe(100);
    expect(stats.primaryCalls).toBe(1);
    expect(stats.fallbackCalls).toBe(0);
  });

  it("OpenAI 风格 cached_tokens 也能解析", async () => {
    vi.stubGlobal("fetch", async () =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { content: "x" } }] }),
        JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 80, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 64 } } }),
        "[DONE]",
      ]),
    );
    const provider = createDeepSeekProvider();
    await collect(provider.complete(REQ, new AbortController().signal));
    expect(providerCallStats().cacheHitTokens).toBe(64);
  });
});

describe("DeepSeek 错误与取消（禁止回落）", () => {
  it("429 直接报错，且即使配置了回落模型也只发一次请求", async () => {
    process.env.LEMO_AI_FALLBACK_MODEL = "should-never-be-used";
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return jsonResponse(429, { error: { code: "rate_limit_exceeded", type: "rate_limit" } }, { "retry-after": "3" });
    });
    const provider = createDeepSeekProvider();
    const { error } = await collect(provider.complete(REQ, new AbortController().signal));
    expect(error).toBeInstanceOf(ProviderError);
    const err = error as ProviderError;
    expect(err.status).toBe(429);
    expect(err.providerCode).toBe("rate_limit_exceeded");
    expect(err.providerType).toBe("rate_limit");
    expect(err.retryAfterMs).toBe(3000);
    expect(urls).toHaveLength(1);
    expect(providerCallStats().fallbackCalls).toBe(0);
    expect(providerCallStats().rateLimited).toBe(1);
  });

  it("5xx 不回落，错误体只保留短码、不带原文", async () => {
    vi.stubGlobal("fetch", async () =>
      jsonResponse(500, { error: { code: "internal_error", type: "server_error", message: "SECRET-UPSTREAM-DETAIL" } }),
    );
    const provider = createDeepSeekProvider();
    const { error } = await collect(provider.complete(REQ, new AbortController().signal));
    const err = error as ProviderError;
    expect(err.status).toBe(500);
    expect(err.message).toBe("模型服务异常（500）");
    expect(JSON.stringify({ m: err.message, c: err.providerCode, t: err.providerType })).not.toContain("SECRET-UPSTREAM-DETAIL");
    expect(providerCallStats().fallbackCalls).toBe(0);
  });

  it("缺少密钥：503 且不发任何请求", async () => {
    delete process.env.LEMO_AI_API_KEY;
    let called = 0;
    vi.stubGlobal("fetch", async () => {
      called += 1;
      return sseResponse(["[DONE]"]);
    });
    const provider = createDeepSeekProvider();
    const { error } = await collect(provider.complete(REQ, new AbortController().signal));
    expect((error as ProviderError).status).toBe(503);
    expect(called).toBe(0);
  });

  it("超时：504 且 timing 阶段为 headers_timeout", async () => {
    vi.stubGlobal("fetch", async (_url: string, init: any) => {
      const controller = new AbortController();
      init.signal.addEventListener("abort", () => controller.abort());
      return new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    });
    const controller = new AbortController();
    const timedOut = AbortSignal.any([controller.signal, AbortSignal.timeout(20)]);
    const provider = createDeepSeekProvider();
    const { error } = await collect(provider.complete(REQ, timedOut));
    const err = error as ProviderError;
    expect(err.status).toBe(504);
    expect(err.timing?.errorKind).toBe("timeout");
    expect(err.timing?.stage).toBe("headers_timeout");
  });

  it("流为空 / 提前结束分别报 empty_stream 与 premature_eof", async () => {
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start(c) { c.close(); } }), { status: 200 }));
    const provider = createDeepSeekProvider();
    const empty = await collect(provider.complete(REQ, new AbortController().signal));
    expect((empty.error as ProviderError).timing?.stage).toBe("empty_stream");

    vi.stubGlobal("fetch", async () => sseResponse([JSON.stringify({ choices: [{ delta: { content: "半" } }] })].slice(0, 0)));
    const noFrames = await collect(provider.complete(REQ, new AbortController().signal));
    expect((noFrames.error as ProviderError).timing?.stage).toBe("empty_stream");

    // 有 data 帧但没有 [DONE]
    vi.stubGlobal("fetch", async () => sseResponse([JSON.stringify({ choices: [{ delta: { content: "半" } }] })]));
    const partial = await collect(provider.complete(REQ, new AbortController().signal));
    expect((partial.error as ProviderError).timing?.stage).toBe("premature_eof");
  });

  it("评测预算用尽时在发请求前拒绝（429）", async () => {
    process.env.LEMO_AI_EVAL_CALL_BUDGET = "1";
    resetProviderBudget();
    let called = 0;
    vi.stubGlobal("fetch", async () => {
      called += 1;
      return sseResponse([JSON.stringify({ choices: [{ delta: { content: "a" } }] }), "[DONE]"]);
    });
    const provider = createDeepSeekProvider();
    await collect(provider.complete(REQ, new AbortController().signal));
    const second = await collect(provider.complete(REQ, new AbortController().signal));
    expect((second.error as ProviderError).status).toBe(429);
    expect(called).toBe(1);
  });
});

describe("供应商选择", () => {
  it("未配置 = 历史默认 zhipu；deepseek 显式启用；未知值 fail-closed", () => {
    expect(resolveProviderName({})).toBe("zhipu");
    expect(resolveProvider({}).ok).toBe(true);
    const zhipu = resolveProvider({});
    if (zhipu.ok) expect(zhipu.name).toBe("zhipu");

    const ds = resolveProvider({ LEMO_AI_PROVIDER: "DeepSeek" });
    expect(ds.ok).toBe(true);
    if (ds.ok) {
      expect(ds.name).toBe("deepseek");
      expect(ds.defaults).toEqual({ baseUrl: DEEPSEEK_DEFAULT_BASE_URL, model: DEEPSEEK_DEFAULT_MODEL });
    }

    const bad = resolveProvider({ LEMO_AI_PROVIDER: "openai" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toContain("不支持的模型供应商");
    expect(() => resolveAgentProvider({ LEMO_AI_PROVIDER: "openai" })).toThrow(/不支持的模型供应商/);
  });

  it("DeepSeek 的 thinking 关闭参数恒定", () => {
    expect(deepSeekExtraBody()).toEqual({ thinking: { type: "disabled" } });
  });
});
