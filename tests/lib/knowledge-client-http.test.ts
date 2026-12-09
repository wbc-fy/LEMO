import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createTurnGuard, retrieveKnowledge } from "../../src/lib/knowledge/client";
import type { KnowledgeConfig } from "../../src/lib/knowledge/config";

/**
 * R1：真实本地 HTTP 服务（不是 mock Response）——
 * 验证「服务端慢」与「响应头已返回、响应体一直不来」两种情形都能被 1500ms 预算切断，
 * 且不会被误判成 schema_error。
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

function config(baseUrl: string, timeoutMs = 300): KnowledgeConfig {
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
    servers.splice(0).map(
      (server) => new Promise<void>((resolve) => server.close(() => resolve())),
    ),
  );
});

describe("knowledge client · 真实本地 HTTP", () => {
  it("响应头之前就慢 → timeout", async () => {
    const baseUrl = await startServer((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({}));
      }, 2_000);
    });

    const outcome = await retrieveKnowledge({
      config: config(baseUrl, 200),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("timeout");
  });

  it("响应头已返回、响应体阻塞 → timeout（不吞 AbortError、不误判 schema_error）", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      // 先 flush 一部分合法前缀，再永远不结束
      res.write('{"status":"ok",');
    });

    const outcome = await retrieveKnowledge({
      config: config(baseUrl, 250),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") {
      expect(outcome.reason).toBe("timeout");
      expect(outcome.reason).not.toBe("schema_error");
    }
  });

  it("用户取消 → aborted（真实连接被断开）", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"status":"ok",');
    });
    const controller = new AbortController();
    const promise = retrieveKnowledge({
      config: config(baseUrl, 5_000),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 80);
    const outcome = await promise;
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("aborted");
  });

  it("正常 JSON 响应可通过（真实连接）", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          evidence_status: "sufficient",
          index_version: INDEX_VERSION,
          hits: [
            {
              chunk_id: "c1",
              doc_id: "d1",
              section: "图片数量",
              excerpt: "单帖最多 9 张图。",
              source_type: "user_help",
              source_id: "docs/help/publish-note.md",
              source_url: "/help",
              source_updated_at: "2026-12-09",
              score: 0.9,
              matched_terms: 2,
              keyword_score: 0.8,
              vector_score: 0.9,
              rank_keyword: 1,
              rank_vector: 1,
            },
          ],
          message: null,
          clarify_prompt: null,
          boundary_note: null,
          request_id: null,
        }),
      );
    });

    const outcome = await retrieveKnowledge({
      config: config(baseUrl, 2_000),
      query: "发布笔记最多几张图",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    expect(outcome.kind).toBe("ok");
    if (outcome.kind === "ok") expect(outcome.response.hits[0].section).toBe("图片数量");
  });
});
