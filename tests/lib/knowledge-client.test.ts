import { describe, expect, it, vi } from "vitest";

import { retrieveKnowledge, createTurnGuard, parseKnowledgeResponse } from "../../src/lib/knowledge/client";
import type { KnowledgeConfig } from "../../src/lib/knowledge/config";

const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";

function config(mode: "off" | "shadow" | "answer" = "answer", timeoutMs = 1500): KnowledgeConfig {
  const active = mode !== "off";
  return {
    enabled: active,
    mode,
    baseUrl: active ? "http://kb.test" : null,
    timeoutMs,
    topK: 5,
    maxEvidenceTokens: 1500,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const hit = {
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
};

const okBody = {
  status: "ok",
  evidence_status: "sufficient",
  index_version: INDEX_VERSION,
  hits: [hit],
  message: null,
  clarify_prompt: null,
  boundary_note: null,
  request_id: null,
};

describe("knowledge client", () => {
  it("off 模式零网络请求", async () => {
    const fetchImpl = vi.fn();
    const outcome = await retrieveKnowledge({ config: config("off"), query: "发布笔记", fetchImpl });
    expect(outcome).toEqual({ kind: "skipped", reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("空查询不发起请求", async () => {
    const fetchImpl = vi.fn();
    const outcome = await retrieveKnowledge({ config: config("answer"), query: "   ", fetchImpl });
    expect(outcome).toEqual({ kind: "skipped", reason: "empty_query" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("每轮最多一次：守卫已用则跳过，且不再发请求", async () => {
    const fetchImpl = vi.fn();
    const guard = createTurnGuard();
    const first = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      fetchImpl: fetchImpl.mockResolvedValue(jsonResponse(okBody)) as unknown as typeof fetch,
      hasRetrieved: guard.hasRetrieved,
      markRetrieved: guard.markRetrieved,
    });
    expect(first.kind).toBe("ok");
    const second = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      fetchImpl,
      hasRetrieved: guard.hasRetrieved,
      markRetrieved: guard.markRetrieved,
    });
    expect(second).toEqual({ kind: "skipped", reason: "already_retrieved" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("answer / shadow 都能拿到证据（是否注入由上层决定）", async () => {
    for (const mode of ["answer", "shadow"] as const) {
      const outcome = await retrieveKnowledge({
        config: config(mode),
        query: "发布笔记",
        fetchImpl: (async () => jsonResponse(okBody)) as unknown as typeof fetch,
      });
      expect(outcome.kind).toBe("ok");
      if (outcome.kind === "ok") {
        expect(outcome.mode).toBe(mode);
        expect(outcome.response.hits[0].section).toBe("图片数量");
      }
    }
  });

  it("请求体只含 query 与 top_k，且打到 /v1/retrieve", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(okBody);
    }) as unknown as typeof fetch;

    await retrieveKnowledge({ config: config("answer"), query: "发布笔记", fetchImpl });
    expect(calls[0].url).toBe("http://kb.test/v1/retrieve");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ query: "发布笔记", top_k: 5 });
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.redirect).toBe("error");
  });

  it("503 → unavailable，不抛异常", async () => {
    const outcome = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      fetchImpl: (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") {
      expect(outcome.reason).toBe("unavailable");
      expect(outcome.status).toBe(503);
    }
  });

  it("其它 HTTP 错误 → http_error", async () => {
    const outcome = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      fetchImpl: (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("http_error");
  });

  it("结构错误 → schema_error（不把坏数据当证据）", async () => {
    const outcome = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      fetchImpl: (async () => jsonResponse({ status: "ok", hits: "nope" })) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("schema_error");
  });

  it("索引版本不匹配 → index_mismatch", async () => {
    const outcome = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      expectedIndexVersion: "idx2.other.1.2",
      fetchImpl: (async () => jsonResponse(okBody)) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("index_mismatch");
  });

  it("超时 → timeout（由内部 1500ms 预算触发）", async () => {
    const fetchImpl = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as unknown as typeof fetch;

    const outcome = await retrieveKnowledge({ config: config("answer", 200), query: "发布笔记", fetchImpl });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("timeout");
  });

  it("用户取消 → aborted（不重试、不排队）", async () => {
    const controller = new AbortController();
    const fetchImpl = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as unknown as typeof fetch;

    const promise = retrieveKnowledge({
      config: config("answer", 5000),
      query: "发布笔记",
      fetchImpl,
      signal: controller.signal,
    });
    controller.abort();
    const outcome = await promise;
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("aborted");
  });

  it("boundary_note / clarify_prompt 原样透传（语义由上层判断）", async () => {
    const body = {
      ...okBody,
      evidence_status: "insufficient",
      boundary_note: "这需要读取你本人账号内的实时数据。",
      clarify_prompt: "缺少零件编号，无法确认通用。",
    };
    const outcome = await retrieveKnowledge({
      config: config("answer"),
      query: "我今天还剩几次额度",
      fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("ok");
    if (outcome.kind === "ok") {
      expect(outcome.response.evidence_status).toBe("insufficient");
      expect(outcome.response.boundary_note).toContain("实时数据");
      expect(outcome.response.clarify_prompt).toContain("零件编号");
    }
  });
});

describe("parseKnowledgeResponse", () => {
  it("缺字段或枚举越界一律拒绝", () => {
    expect(parseKnowledgeResponse(null)).toBeNull();
    expect(parseKnowledgeResponse({})).toBeNull();
    expect(parseKnowledgeResponse({ ...okBody, evidence_status: "maybe" })).toBeNull();
    expect(parseKnowledgeResponse({ ...okBody, index_version: "" })).toBeNull();
    expect(parseKnowledgeResponse({ ...okBody, hits: [{}] })).toBeNull();
  });

  it("合法响应可解析", () => {
    const parsed = parseKnowledgeResponse(okBody);
    expect(parsed?.hits).toHaveLength(1);
    expect(parsed?.index_version).toBe(INDEX_VERSION);
  });
});
