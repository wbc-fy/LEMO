import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createTurnGuard, retrieveKnowledge } from "../../src/lib/knowledge/client";
import type { KnowledgeConfig } from "../../src/lib/knowledge/config";

/**
 * T2：非 200 响应统一走**非阻塞** discardBody。
 * 若把清理写成 await（旧实现），一个"迟迟不结束"的错误响应体会把调用预算拖长。
 */

const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";
const CONFIG_SHA = "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601";

const servers: Server[] = [];

async function startServer(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

function config(baseUrl: string, timeoutMs = 1500): KnowledgeConfig {
  return {
    enabled: true,
    mode: "answer",
    baseUrl,
    timeoutMs,
    topK: 5,
    maxEvidenceTokens: 1500,
    expectation: { configSha256: CONFIG_SHA, indexVersion: INDEX_VERSION, engine: "hybrid" },
    healthTtlMs: 60_000,
  };
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

describe("T2 非 200 响应清理不阻塞", () => {
  it("503 且响应体一直不结束 → 立即返回 unavailable，不被清理拖住", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(503, { "Content-Type": "application/json" });
      // 只写一小段，然后永不结束：任何 await body.cancel()/读取都会挂住
      res.write('{"error":"busy"');
    });

    const started = Date.now();
    const outcome = await retrieveKnowledge({
      config: config(baseUrl, 1_500),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    const elapsed = Date.now() - started;

    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") {
      expect(outcome.reason).toBe("unavailable");
      expect(outcome.status).toBe(503);
    }
    // 非阻塞清理：远早于超时预算返回
    expect(elapsed).toBeLessThan(500);
  });

  it("其它非 200（500）且响应体不结束 → 立即返回 http_error", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.write('{"error":"boom"');
    });

    const started = Date.now();
    const outcome = await retrieveKnowledge({
      config: config(baseUrl, 1_500),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    const elapsed = Date.now() - started;

    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") {
      expect(outcome.reason).toBe("http_error");
      expect(outcome.status).toBe(500);
    }
    expect(elapsed).toBeLessThan(500);
  });
});
