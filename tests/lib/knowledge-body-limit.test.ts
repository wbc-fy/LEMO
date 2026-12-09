import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createTurnGuard, retrieveKnowledge } from "../../src/lib/knowledge/client";
import type { KnowledgeConfig } from "../../src/lib/knowledge/config";

/** S1：真实 HTTP 服务返回超大响应体，验证"超限即断 + 映射 body_too_large + 不拖长预算"。 */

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

describe("S1 响应体超限", () => {
  it("超过 256KB 的真实响应 → body_too_large（不是 timeout / schema_error）", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      // 先给一个合法的 JSON 前缀，再灌入远超上限的填充，模拟异常大响应
      res.write('{"status":"ok","evidence_status":"sufficient","index_version":"' + INDEX_VERSION + '","hits":[');
      const chunk = "x".repeat(64 * 1024);
      for (let i = 0; i < 8; i++) res.write(chunk);
      res.end();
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
    if (outcome.kind === "failed") expect(outcome.reason).toBe("body_too_large");
    // 超限即断：不能等整条流读完（8×64KB 也应远早于 1.5s 预算）
    expect(elapsed).toBeLessThan(1_500);
  });

  it("响应体合法但单个 excerpt 超长 → schema_error（与超限区分）", async () => {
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
              excerpt: "x".repeat(3000), // 超过 MAX_EXCERPT_CHARS=2000，但整体远小于 256KB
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
      config: config(baseUrl),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("schema_error");
  });

  it("超限后连接被释放：后续请求仍可正常完成", async () => {
    let served = 0;
    const baseUrl = await startServer((_req, res) => {
      served += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      if (served === 1) {
        res.write('{"hits":[');
        for (let i = 0; i < 6; i++) res.write("y".repeat(64 * 1024));
        res.end();
        return;
      }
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
              matched_terms: 1,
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

    const first = await retrieveKnowledge({
      config: config(baseUrl),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    expect(first.kind).toBe("failed");

    const second = await retrieveKnowledge({
      config: config(baseUrl),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
    });
    expect(second.kind).toBe("ok");
  });
});
