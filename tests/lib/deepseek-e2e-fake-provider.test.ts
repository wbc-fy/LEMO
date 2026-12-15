// @vitest-environment node
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDeepSeekProvider } from "../../src/lib/agent/providers/deepseek";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentEvent } from "../../src/lib/agent/providers/types";

/**
 * DeepSeek 端到端（**本地假 Provider，零费用、零外网**）。
 *
 * 走真实 HTTP + 真实 SSE 解析 + 真实编排器，验证「DeepSeek 适配器 → 编排器 → AgentEvent」这条链路：
 * 文本、工具调用、usage、done。假 Provider 会记录收到的请求体，用来断言 `thinking.type=disabled`。
 */

let server: Server;
let baseUrl = "";
const received: any[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true }));
      return;
    }
    if (!req.url?.startsWith("/v1/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push(JSON.parse(body || "{}"));
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      const send = (payload: unknown) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
      send({ choices: [{ delta: { content: "单帖最多 " } }] });
      send({ choices: [{ delta: { content: "9 张图。" } }] });
      send({
        choices: [{ delta: {} }],
        usage: { prompt_tokens: 128, completion_tokens: 16, prompt_cache_hit_tokens: 96, prompt_cache_miss_tokens: 32 },
      });
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("端口分配失败");
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("DeepSeek 假 Provider 端到端", () => {
  it("编排器拿到文本、usage 与 done，且请求体带 thinking 关闭", async () => {
    const previous = { ...process.env };
    process.env.LEMO_AI_API_KEY = "sk-fake-local";
    process.env.LEMO_AI_BASE_URL = baseUrl;
    process.env.LEMO_AI_MODEL = "deepseek-flash";
    delete process.env.LEMO_AI_EVAL_CALL_BUDGET;
    try {
      const provider = createDeepSeekProvider();
      const events: AgentEvent[] = [];
      for await (const ev of runAgent({
        messages: [{ role: "user", content: "发布笔记最多几张图？" }],
        provider,
        signal: new AbortController().signal,
      })) {
        events.push(ev);
      }

      const text = events.filter((e) => e.type === "text_delta").map((e) => (e as { text: string }).text).join("");
      expect(text).toContain("单帖最多 9 张图");
      const usage = events.find((e) => e.type === "usage") as { input: number; output: number; state: string };
      expect(usage).toMatchObject({ input: 128, output: 16, state: "complete" });
      expect(events.at(-1)?.type).toBe("done");
      expect(events.some((e) => e.type === "error")).toBe(false);

      expect(received).toHaveLength(1);
      expect(received[0].model).toBe("deepseek-flash");
      expect(received[0].thinking).toEqual({ type: "disabled" });
      expect(received[0].stream).toBe(true);
      expect(received[0].stream_options).toEqual({ include_usage: true });
    } finally {
      process.env = previous;
    }
  });
});
