import { describe, expect, it, vi } from "vitest";

import {
  createTurnGuard,
  MAX_QUERY_CHARS,
  retrieveKnowledge,
} from "../../src/lib/knowledge/client";
import type { KnowledgeConfig } from "../../src/lib/knowledge/config";

const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";
const CONFIG_SHA = "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601";

function config(mode: "off" | "shadow" | "answer" = "answer", timeoutMs = 1500): KnowledgeConfig {
  const active = mode !== "off";
  return {
    enabled: active,
    mode,
    baseUrl: active ? "http://kb.test" : null,
    timeoutMs,
    topK: 5,
    maxEvidenceTokens: 1500,
    expectation: { configSha256: CONFIG_SHA, indexVersion: INDEX_VERSION, engine: "hybrid" },
    healthTtlMs: 60_000,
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

function run(
  overrides: Partial<Parameters<typeof retrieveKnowledge>[0]> & { fetchImpl?: typeof fetch } = {},
) {
  const guard = createTurnGuard();
  return retrieveKnowledge({
    config: config("answer"),
    query: "发布笔记",
    expectedIndexVersion: INDEX_VERSION,
    guard,
    ...overrides,
  });
}

describe("knowledge client · 基本行为", () => {
  it("off 模式零网络请求", async () => {
    const fetchImpl = vi.fn();
    const outcome = await retrieveKnowledge({
      config: config("off"),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard: createTurnGuard(),
      fetchImpl,
    });
    expect(outcome).toEqual({ kind: "skipped", reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("空查询不发起请求", async () => {
    const fetchImpl = vi.fn();
    const outcome = await run({ query: "   ", fetchImpl });
    expect(outcome).toEqual({ kind: "skipped", reason: "empty_query" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("请求体只含 query 与 top_k，打到 /v1/retrieve", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(okBody);
    }) as unknown as typeof fetch;

    await run({ fetchImpl });
    expect(calls[0].url).toBe("http://kb.test/v1/retrieve");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ query: "发布笔记", top_k: 5 });
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.redirect).toBe("error");
  });

  it("answer / shadow 都能拿到证据（是否注入由上层决定）", async () => {
    for (const mode of ["answer", "shadow"] as const) {
      const outcome = await run({
        config: config(mode),
        fetchImpl: (async () => jsonResponse(okBody)) as unknown as typeof fetch,
      });
      expect(outcome.kind).toBe("ok");
      if (outcome.kind === "ok") {
        expect(outcome.mode).toBe(mode);
        expect(outcome.response.hits[0].section).toBe("图片数量");
      }
    }
  });

  it("boundary_note / clarify_prompt 原样透传", async () => {
    const body = {
      ...okBody,
      evidence_status: "insufficient",
      boundary_note: "这需要读取你本人账号内的实时数据。",
      clarify_prompt: "缺少零件编号，无法确认通用。",
    };
    const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
    expect(outcome.kind).toBe("ok");
    if (outcome.kind === "ok") {
      expect(outcome.response.boundary_note).toContain("实时数据");
      expect(outcome.response.clarify_prompt).toContain("零件编号");
    }
  });
});

describe("knowledge client · R1 取消与超时", () => {
  it("入口已取消：零网络调用，返回 aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn();
    const outcome = await run({ signal: controller.signal, fetchImpl });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("aborted");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("请求中途取消：aborted，且不接受迟到响应", async () => {
    const controller = new AbortController();
    const fetchImpl = ((_: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        setTimeout(() => resolve(jsonResponse(okBody)), 50);
      })) as unknown as typeof fetch;

    const promise = run({ signal: controller.signal, fetchImpl });
    controller.abort();
    const outcome = await promise;
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("aborted");
  });

  it("超时覆盖响应体读取：headers 正常但 body 阻塞 → timeout（不是 schema_error）", async () => {
    const fetchImpl = ((_: string, init?: RequestInit) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"status":"ok",'));
              // body 之后一直不结束，等待超时
              init?.signal?.addEventListener("abort", () =>
                controller.error(new DOMException("aborted", "AbortError")),
              );
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )) as unknown as typeof fetch;

    const outcome = await run({ config: config("answer", 200), fetchImpl });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("timeout");
  });

  it("响应体不是合法 JSON → schema_error（与 timeout 区分）", async () => {
    const outcome = await run({
      fetchImpl: (async () => new Response("not json at all", { status: 200 })) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("schema_error");
  });

  it("超时后定时器与监听器被清理（不残留）", async () => {
    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    await run({
      signal: controller.signal,
      fetchImpl: (async () => jsonResponse(okBody)) as unknown as typeof fetch,
    });
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });
});

describe("knowledge client · R2 严格校验", () => {
  it("source_type 只接受 user_help / model_profile / model_guide", async () => {
    for (const sourceType of ["user_help", "model_profile", "model_guide"] as const) {
      const body = { ...okBody, hits: [{ ...hit, source_type: sourceType }] };
      const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
      expect(outcome.kind).toBe("ok");
    }
    const body = { ...okBody, hits: [{ ...hit, source_type: "private_message" }] };
    const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("schema_error");
  });

  it("hits 超过请求 top_k 被拒绝", async () => {
    const many = Array.from({ length: 6 }, (_, index) => ({ ...hit, chunk_id: `c${index}` }));
    const outcome = await run({
      fetchImpl: (async () => jsonResponse({ ...okBody, hits: many })) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("semantic_error");
  });

  it("重复 chunk_id 被拒绝", async () => {
    const body = { ...okBody, hits: [hit, { ...hit, section: "另一段" }] };
    const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("semantic_error");
  });

  it("异常来源标识被拒绝（绝对路径 / 上级目录 / 协议）", async () => {
    for (const bad of ["/etc/passwd", "../../secret.md", "http://evil/x.md", "docs\\help\\a.md"]) {
      const body = { ...okBody, hits: [{ ...hit, source_id: bad }] };
      const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
      expect(outcome.kind, bad).toBe("failed");
      if (outcome.kind === "failed") expect(outcome.reason, bad).toBe("schema_error");
    }
  });

  it("status/evidence_status/hits 语义不一致被拒绝", async () => {
    const cases = [
      { ...okBody, status: "empty" }, // empty 却带命中
      { ...okBody, status: "empty", hits: [], evidence_status: "sufficient" }, // empty 却不是 none
      { ...okBody, hits: [], evidence_status: "sufficient" }, // ok 却无命中且非 conflict
      { ...okBody, evidence_status: "none" }, // ok 但 none
    ];
    for (const body of cases) {
      const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
      expect(outcome.kind).toBe("failed");
      if (outcome.kind === "failed") expect(outcome.reason).toBe("semantic_error");
    }
  });

  it("conflict + 空 hits 是合法契约（不得误杀）", async () => {
    const body = { ...okBody, status: "ok", evidence_status: "conflict", hits: [] };
    const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
    expect(outcome.kind).toBe("ok");
    if (outcome.kind === "ok") {
      expect(outcome.response.evidence_status).toBe("conflict");
      expect(outcome.response.hits).toHaveLength(0);
    }
  });

  it("未知字段被剥夺，不透传给下游", async () => {
    const body = { ...okBody, hits: [{ ...hit, private_note: "内部字段" }], internal_debug: true };
    const outcome = await run({ fetchImpl: (async () => jsonResponse(body)) as unknown as typeof fetch });
    expect(outcome.kind).toBe("failed"); // strict() 直接拒绝未知字段
    if (outcome.kind === "failed") expect(outcome.reason).toBe("schema_error");
  });

  it("响应体超上限被拒绝", async () => {
    const huge = { ...okBody, hits: [{ ...hit, excerpt: "x".repeat(5000) }] };
    const outcome = await run({ fetchImpl: (async () => jsonResponse(huge)) as unknown as typeof fetch });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("schema_error");
  });

  it("503 → unavailable；其它 HTTP 错误 → http_error", async () => {
    const busy = await run({
      fetchImpl: (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch,
    });
    expect(busy.kind).toBe("failed");
    if (busy.kind === "failed") expect(busy.reason).toBe("unavailable");

    const boom = await run({
      fetchImpl: (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch,
    });
    expect(boom.kind).toBe("failed");
    if (boom.kind === "failed") expect(boom.reason).toBe("http_error");
  });
});

describe("knowledge client · R3 版本校验", () => {
  it("缺少 expectedIndexVersion 时不放行（index_unverified），零网络调用", async () => {
    const fetchImpl = vi.fn();
    const outcome = await retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      expectedIndexVersion: "",
      guard: createTurnGuard(),
      fetchImpl,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("index_unverified");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("索引版本不匹配 → index_mismatch", async () => {
    const outcome = await run({
      expectedIndexVersion: "idx2.other.1.2",
      fetchImpl: (async () => jsonResponse(okBody)) as unknown as typeof fetch,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") expect(outcome.reason).toBe("index_mismatch");
  });
});

describe("knowledge client · R4 单轮守卫", () => {
  it("同一守卫并发两次调用只发生一次网络请求", async () => {
    const guard = createTurnGuard();
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return jsonResponse(okBody);
    }) as unknown as typeof fetch;

    const [first, second] = await Promise.all([
      retrieveKnowledge({
        config: config("answer"),
        query: "发布笔记",
        expectedIndexVersion: INDEX_VERSION,
        guard,
        fetchImpl,
      }),
      retrieveKnowledge({
        config: config("answer"),
        query: "发布笔记",
        expectedIndexVersion: INDEX_VERSION,
        guard,
        fetchImpl,
      }),
    ]);
    expect(calls).toBe(1);
    expect([first.kind, second.kind].sort()).toEqual(["ok", "skipped"]);
    const skipped = [first, second].find((item) => item.kind === "skipped");
    expect(skipped).toEqual({ kind: "skipped", reason: "already_retrieved" });
  });

  it("守卫在首次 await 之前同步占位", async () => {
    const guard = createTurnGuard();
    const promise = retrieveKnowledge({
      config: config("answer"),
      query: "发布笔记",
      expectedIndexVersion: INDEX_VERSION,
      guard,
      fetchImpl: (() => new Promise<Response>(() => {})) as unknown as typeof fetch,
    });
    // 尚未 await，占位必须已经生效
    expect(guard.hasRetrieved()).toBe(true);
    void promise;
  });
});

describe("knowledge client · R5 查询长度", () => {
  it("500 字符边界：等于上限可通过，超过即结构化跳过", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(okBody));

    const atLimit = await run({ query: "模".repeat(MAX_QUERY_CHARS), fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(atLimit.kind).toBe("ok");

    const over = await run({ query: "模".repeat(MAX_QUERY_CHARS + 1), fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(over).toEqual({ kind: "skipped", reason: "query_too_long" });
    expect(fetchImpl).toHaveBeenCalledTimes(1); // 超长那次没有发请求
  });

  it("中英文混合超长也被拦截，且不截断", async () => {
    const mixed = "发布笔记最多几张图".repeat(60);
    const fetchImpl = vi.fn();
    const outcome = await run({ query: mixed, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(outcome).toEqual({ kind: "skipped", reason: "query_too_long" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("中英文混合在限长内可正常请求，且原文不做改写", async () => {
    const mixed = `发布笔记 ${"a".repeat(20)} 最多几张图`;
    let sent = "";
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)).query;
      return jsonResponse(okBody);
    }) as unknown as typeof fetch;
    const outcome = await run({ query: mixed, fetchImpl });
    expect(outcome.kind).toBe("ok");
    expect(sent).toBe(mixed);
  });
});
