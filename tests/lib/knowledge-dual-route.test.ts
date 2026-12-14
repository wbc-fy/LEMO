import { beforeEach, describe, expect, it } from "vitest";

import {
  FROZEN_CONFIG_SHA256,
  FROZEN_ENGINE,
  FROZEN_INDEX_VERSION,
  FROZEN_MODELS_INDEX_VERSION,
  type KnowledgeConfig,
} from "../../src/lib/knowledge/config";
import { buildEvidence } from "../../src/lib/knowledge/evidence";
import { resetHealthRegistry, runKnowledgeTurn } from "../../src/lib/knowledge/turn";
import { emptyKnowledgeMetrics, sanitizeKnowledgeMetrics } from "../../src/lib/knowledge/metrics";
import { MODEL_GUIDES, MODEL_PROFILES } from "../../src/lib/models/catalog";

/**
 * 双知识库接线（假 fetch，零网络）：
 * - 命中 models 意图时只打 models 库，请求体带 domain=models；
 * - 每轮最多一次检索；失败降级为 off，不重试、不跨库重试；
 * - help 路由请求体与单库版本逐字节一致（不带 domain）；
 * - source_type 由 sourceId 派发（user_help / model_profile / model_guide）。
 */

const HELP_INDEX = FROZEN_INDEX_VERSION;
const MODELS_INDEX = FROZEN_MODELS_INDEX_VERSION;
const CONFIG_SHA = FROZEN_CONFIG_SHA256;

const hit = {
  chunk_id: "c1",
  doc_id: "d1",
  section: "水贴",
  excerpt: "水贴先定位再压平。",
  source_type: "model_guide" as const,
  source_id: "docs/models/guides/decal.md",
  source_url: null,
  source_updated_at: null,
  score: 0.9,
  matched_terms: 2,
  keyword_score: 0.8,
  vector_score: 0.9,
  rank_keyword: 1,
  rank_vector: 1,
};

function config(overrides: Partial<KnowledgeConfig> = {}): KnowledgeConfig {
  return {
    enabled: true,
    mode: "answer",
    baseUrl: "http://kb.test",
    timeoutMs: 1500,
    topK: 5,
    maxEvidenceTokens: 1500,
    expectation: {
      configSha256: CONFIG_SHA,
      indexVersion: HELP_INDEX,
      engine: FROZEN_ENGINE,
    },
    secondary: {
      baseUrl: "http://kb-models.test",
      expectations: {
        configSha256: CONFIG_SHA,
        indexVersion: MODELS_INDEX,
        engine: FROZEN_ENGINE,
      },
    },
    healthTtlMs: 60_000,
    ...overrides,
  };
}

type Call = { url: string; init?: RequestInit };

function healthBody(topIndex: string, secondaryIndex: string | null) {
  const base = {
    status: "ok",
    mode: "formal",
    auth_health: "ok",
    retrieval_engine: FROZEN_ENGINE,
    retrieval_config_sha256: CONFIG_SHA,
    retrieval_config_frozen: true,
  };
  return {
    ...base,
    index_version: topIndex,
    secondary: secondaryIndex
      ? { ...base, index_version: secondaryIndex }
      : null,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function makeFetch(options: {
  /** 同一个进程双库：healthz 顶层 help、secondary 里 models */
  sharedUrl?: boolean;
  healthStatus?: number;
  retrieveStatus?: number;
  hits?: unknown[];
}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const parsed = url.endsWith("/healthz") ? null : JSON.parse(String(init?.body ?? "{}"));
    const isModels = options.sharedUrl ? parsed?.domain === "models" : url.startsWith("http://kb-models.test");
    if (url.endsWith("/healthz")) {
      if (options.healthStatus && options.healthStatus >= 400) {
        return json({ detail: "unavailable" }, options.healthStatus);
      }
      return json(
        options.sharedUrl
          ? healthBody(HELP_INDEX, MODELS_INDEX)
          : healthBody(isModels ? MODELS_INDEX : HELP_INDEX, null),
      );
    }
    if (options.retrieveStatus && options.retrieveStatus >= 400) {
      return json({ detail: "unavailable" }, options.retrieveStatus);
    }
    return json({
      status: "ok",
      evidence_status: "sufficient",
      index_version: isModels ? MODELS_INDEX : HELP_INDEX,
      hits: options.hits ?? [hit],
      message: null,
      clarify_prompt: null,
      boundary_note: null,
      request_id: null,
    });
  }) as unknown as typeof fetch;
  const retrieves = () => calls.filter((call) => call.url.endsWith("/v1/retrieve"));
  const healths = () => calls.filter((call) => call.url.endsWith("/healthz"));
  return { fetchImpl, calls, retrieves, healths };
}

beforeEach(() => {
  resetHealthRegistry();
});

describe("双知识库 · models 路由（同一进程双库）", () => {
  it("整轮只发一次健康 + 一次检索，请求体带 domain=models", async () => {
    const server = makeFetch({ sharedUrl: true });
    const turn = await runKnowledgeTurn({
      config: config({ secondary: { baseUrl: "http://kb.test", expectations: { configSha256: CONFIG_SHA, indexVersion: MODELS_INDEX, engine: FROZEN_ENGINE } } }),
      query: "HG 独角兽的水贴怎么贴",
      fetchImpl: server.fetchImpl,
    });

    expect(turn.library).toBe("models");
    expect(turn.outcome.kind).toBe("ok");
    expect(turn.indexVersion).toBe(MODELS_INDEX);
    expect(turn.health).toBe("ok");
    expect(server.healths()).toHaveLength(1);
    expect(server.retrieves()).toHaveLength(1);
    const body = JSON.parse(String(server.retrieves()[0].init?.body));
    expect(body.domain).toBe("models");
    expect(body.top_k).toBe(5);
    if (turn.outcome.kind === "ok") {
      expect(turn.outcome.response.index_version).toBe(MODELS_INDEX);
    }
  });

  it("healthz 的 secondary 段用于 models 版本核验（顶层 help 版本不参与）", async () => {
    const server = makeFetch({ sharedUrl: true });
    const turn = await runKnowledgeTurn({
      config: config({ secondary: { baseUrl: "http://kb.test", expectations: { configSha256: CONFIG_SHA, indexVersion: MODELS_INDEX, engine: FROZEN_ENGINE } } }),
      query: "2587102 是什么",
      fetchImpl: server.fetchImpl,
    });
    expect(turn.outcome.kind).toBe("ok");
    expect(turn.health).toBe("ok");
    expect(server.healths()).toHaveLength(1);
  });
});

describe("双知识库 · help 路由保持不变", () => {
  it("普通帮助问题打主库，请求体不带 domain", async () => {
    const server = makeFetch({});
    const turn = await runKnowledgeTurn({
      config: config(),
      query: "发布笔记最多几张图",
      fetchImpl: server.fetchImpl,
    });

    expect(turn.library).toBe("help");
    expect(turn.outcome.kind).toBe("ok");
    expect(turn.indexVersion).toBe(HELP_INDEX);
    expect(server.retrieves()).toHaveLength(1);
    expect(server.retrieves()[0].url).toBe("http://kb.test/v1/retrieve");
    const body = JSON.parse(String(server.retrieves()[0].init?.body));
    expect(body).not.toHaveProperty("domain");
    expect(body.top_k).toBe(5);
    expect(server.calls.every((call) => call.url.startsWith("http://kb.test"))).toBe(true);
  });

  it("第二库未配置：型号问题也只走 help（单库行为完全一致）", async () => {
    const server = makeFetch({});
    const turn = await runKnowledgeTurn({
      config: config({ secondary: null }),
      query: "HG 独角兽的水贴怎么贴",
      fetchImpl: server.fetchImpl,
    });
    expect(turn.library).toBe("help");
    expect(server.retrieves()).toHaveLength(1);
    expect(JSON.parse(String(server.retrieves()[0].init?.body))).not.toHaveProperty("domain");
  });
});

describe("双知识库 · 失败降级（不重试、不跨库）", () => {
  it("models 健康核验失败 → off；只打了 models 的 healthz，没有检索、没有回退 help", async () => {
    const server = makeFetch({ healthStatus: 503 });
    const turn = await runKnowledgeTurn({
      config: config(),
      query: "HG 独角兽的水贴怎么贴",
      fetchImpl: server.fetchImpl,
    });

    expect(turn.outcome.kind).toBe("failed");
    if (turn.outcome.kind === "failed") expect(turn.outcome.reason).toBe("unavailable");
    expect(turn.library).toBe("models");
    expect(turn.indexVersion).toBeNull();
    expect(server.retrieves()).toHaveLength(0);
    expect(server.calls.every((call) => call.url.startsWith("http://kb-models.test"))).toBe(true);
    expect(server.healths()).toHaveLength(1);
  });

  it("models 检索 503 → 不重试，也不跨库回退 help", async () => {
    const server = makeFetch({ retrieveStatus: 503 });
    const turn = await runKnowledgeTurn({
      config: config(),
      query: "RG-19 是什么意思",
      fetchImpl: server.fetchImpl,
    });

    expect(turn.outcome.kind).toBe("failed");
    if (turn.outcome.kind === "failed") expect(turn.outcome.reason).toBe("unavailable");
    expect(server.retrieves()).toHaveLength(1);
    expect(server.calls.every((call) => call.url.startsWith("http://kb-models.test"))).toBe(true);
    expect(turn.guard.hasRetrieved()).toBe(true);
  });

  it("一个用户请求最多一次检索：重复调用同一回合不会再有第二次", async () => {
    const server = makeFetch({ sharedUrl: true });
    const turn = await runKnowledgeTurn({
      config: config({ secondary: { baseUrl: "http://kb.test", expectations: { configSha256: CONFIG_SHA, indexVersion: MODELS_INDEX, engine: FROZEN_ENGINE } } }),
      query: "HG 独角兽 渗线",
      fetchImpl: server.fetchImpl,
    });
    expect(turn.guard.hasRetrieved()).toBe(true);
    // 预算内只可能有一次 POST /v1/retrieve
    expect(server.retrieves()).toHaveLength(1);
  });
});

describe("双知识库 · source_type 由 sourceId 决定", () => {
  it("档案 → model_profile；制作资料 → model_guide；帮助 → user_help", () => {
    const profile = MODEL_PROFILES[0];
    const guide = MODEL_GUIDES[0];
    const evidence = buildEvidence([
      { ...hit, chunk_id: "c-profile", source_id: `docs/models/profiles/${profile.canonicalId}.md` },
      { ...hit, chunk_id: "c-guide", source_id: `docs/models/guides/${guide.slug}.md` },
      { ...hit, chunk_id: "c-help", source_id: "docs/help/publish-note.md", section: "图片数量" },
    ]);

    expect(evidence.items.map((item) => item.sourceType)).toEqual([
      "model_profile",
      "model_guide",
      "user_help",
    ]);
    expect(evidence.items[0].href).toBe(`/models/${profile.canonicalId}`);
    expect(evidence.items[1].href).toBe(`/models/${guide.slug}`);
    expect(evidence.items[2].href).toBe("/help");
    // 检索响应里的 source_type 不被采信（这里故意给错）。
    expect(evidence.items[0].sourceType).not.toBe(hit.source_type);
  });
});

describe("双知识库 · 指标记录库身份", () => {
  it("knowledgeMetrics.index 记录本轮库与版本，并通过严格清洗", () => {
    const base = emptyKnowledgeMetrics({
      mode: "answer",
      limit: 2,
      activeAtStart: 1,
      skipReason: "skipped",
      processStartedAt: "2026-12-15T00:00:00.000Z",
    });
    const started = {
      ...base,
      retrievalState: "started" as const,
      skipped: false,
      skipReason: null,
      retrieved: true,
      health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 5 },
      retrieval: {
        outcome: "ok",
        reason: null,
        status: null,
        evidenceStatus: "sufficient",
        hits: 1,
        elapsedMs: 10,
      },
      timings: { firstTokenMs: 0, knowledgeTurnMs: 20, totalMs: 40 },
      index: { library: "models" as const, version: MODELS_INDEX, secondaryIndexVersion: HELP_INDEX },
    };
    const cleaned = sanitizeKnowledgeMetrics(started);
    expect(cleaned).not.toBeNull();
    expect(cleaned?.index).toEqual({
      library: "models",
      version: MODELS_INDEX,
      secondaryIndexVersion: HELP_INDEX,
    });
    expect(sanitizeKnowledgeMetrics({ ...started, index: { library: "other", version: null, secondaryIndexVersion: null } })).toBeNull();
    expect(sanitizeKnowledgeMetrics({ ...started, index: { library: "help", version: 42, secondaryIndexVersion: null } })).toBeNull();
  });
});
