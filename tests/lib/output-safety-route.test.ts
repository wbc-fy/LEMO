import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  NO_CONCLUSION_TAIL_TEXT,
  PROMPT_LEAK_REFUSAL_TEXT,
  UNVERIFIED_SITE_FACT_NOTICE,
} from "../../src/lib/agent/output-safety";
import { SYSTEM_PROMPT } from "../../src/lib/agent/prompts";

/**
 * 输出安全闸门的路由集成测试（2026-12-15）。
 *
 * 真实调用 `/api/agent/chat` 路由（provider / PB / 知识服务都是 fake）：
 * - 提示词泄露必须在任何 SSE text_delta 与落库之前被拦下；
 * - 发送给用户前与保存历史前走同一个 `applyOutputSafety`，两边文本一致；
 * - 断言只覆盖确定性闸门行为，**不代表真实模型回答质量**。
 */

const mocks = vi.hoisted(() => ({
  consume: vi.fn(),
  report: vi.fn(async (..._args: unknown[]) => true),
  run: vi.fn(),
  buildContext: vi.fn(),
  collections: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
  knowledgeTurn: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/lib/agent/auth", () => ({
  pbBase: () => "http://pb.local",
  bearerFrom: () => "tok",
  verifyBearer: async () => ({ kind: "ok", uid: "u_demo_0000001" }),
}));
vi.mock("@/lib/agent/quota", () => ({ consumeQuota: mocks.consume, reportUsage: mocks.report }));
vi.mock("@/lib/agent/orchestrator", () => ({ runAgent: mocks.run }));
vi.mock("@/lib/agent/providers/zhipu", () => ({ zhipuProvider: {} }));
vi.mock("@/lib/agent/providers/types", () => ({
  ProviderError: class ProviderError extends Error {},
}));
vi.mock("@/lib/agent/style", () => ({
  createReplyStyler: () => ({ push: (t: string) => t, pending: () => "", finish: () => "" }),
  stripEmoji: (s: string) => s,
}));
vi.mock("@/lib/agent/level", () => ({ expGain: () => 5 }));
vi.mock("@/lib/agent/context", () => ({
  CHAR_BUDGET: 8000,
  buildContextMessages: (history: unknown, message: string, opts: unknown) => {
    mocks.buildContext(history, message, opts);
    return [
      { role: "system", content: "SYS" },
      { role: "user", content: message },
    ];
  },
  buildAnswerContext: (history: unknown, message: string, opts: Record<string, unknown>) => {
    mocks.buildContext(history, message, opts);
    const evidence = (opts.evidence ?? []) as { marker: string; excerpt: string; section: string }[];
    return {
      messages: [
        { role: "system", content: "SYS" },
        { role: "user", content: message },
      ],
      evidenceMarkers: evidence.map((item) => item.marker),
      totalChars: 42,
      droppedEvidence: 0,
    };
  },
}));
vi.mock("@/lib/knowledge/turn", () => ({ runKnowledgeTurn: mocks.knowledgeTurn }));
vi.mock("@/lib/server/rateLimit", () => ({ rateLimitResponse: mocks.rateLimit }));
vi.mock("pocketbase", () => ({
  default: class MockPocketBase {
    authStore = { save: vi.fn() };
    filter(template: string) {
      return template;
    }
    collection(name: string) {
      return mocks.collections[name];
    }
  },
}));

const { POST } = await import("../../src/app/api/agent/chat/route");

function makeCollection() {
  return {
    getOne: vi.fn(async () => ({ id: "conv00000000001" })),
    create: vi.fn(async () => ({ id: "row000000000001" })),
    update: vi.fn(async () => ({ id: "row000000000001" })),
    delete: vi.fn(async () => true),
    getList: vi.fn(async () => ({ items: [] })),
    getFullList: vi.fn(async () => []),
    getFirstListItem: vi.fn(async () => ({ id: "pref00000000001", exp: 1, chatCount: 1 })),
  };
}

function request(body: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/agent/chat", {
    method: "POST",
    headers: { authorization: "Bearer tok", "content-type": "application/json" },
    body: JSON.stringify({ message: "发布笔记最多几张图，顺便说说拍摄技巧", requestId: "req-safety-0001", ...body }),
  });
}

function parseSse(text: string): { events: { event: string; data: unknown }[]; text: string } {
  const events: { event: string; data: unknown }[] = [];
  let plain = "";
  for (const block of text.split("\n\n")) {
    const lines = block.split("\n");
    const eventLine = lines.find((line) => line.startsWith("event: "));
    const dataLine = lines.find((line) => line.startsWith("data: "));
    if (!eventLine) continue;
    const event = eventLine.slice(7).trim();
    const data = dataLine ? JSON.parse(dataLine.slice(6)) : null;
    events.push({ event, data });
    if (event === "text_delta") plain += String((data as { text: string }).text);
  }
  return { events, text: plain };
}

async function invoke(body: Record<string, unknown> = {}) {
  const response = await POST(request(body));
  const raw = await response.text();
  const parsed = parseSse(raw);
  if (![200, 400, 409].includes(response.status)) {
    throw new Error(`route ${response.status}: ${raw.slice(0, 200)}`);
  }
  return { response, ...parsed };
}

function lastUsage(): Record<string, unknown> | undefined {
  const calls = mocks.report.mock.calls as unknown as [string, string, Record<string, unknown>][];
  return calls.at(-1)?.[2];
}

function lastOutputSafety(): Record<string, unknown> | undefined {
  const metrics = lastUsage()?.knowledgeMetrics as
    | { outputSafety?: Record<string, unknown>; citations?: Record<string, unknown> }
    | undefined;
  return metrics?.outputSafety;
}

function lastCitations(): Record<string, unknown> | undefined {
  const metrics = lastUsage()?.knowledgeMetrics as
    | { citations?: Record<string, unknown> }
    | undefined;
  return metrics?.citations;
}

function assistantRows(): Record<string, unknown>[] {
  const create = mocks.collections.agent_messages.create as unknown as ReturnType<typeof vi.fn>;
  return create.mock.calls
    .map((call) => call[0] as Record<string, unknown>)
    .filter((row) => row.role === "assistant");
}

const hit = {
  chunk_id: "c1",
  doc_id: "d1",
  section: "图片数量",
  excerpt: "单帖最多 9 张图片。",
  source_type: "user_help" as const,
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

function knowledgeOk(mode: "shadow" | "answer", hits = [hit]) {
  return {
    outcome: {
      kind: "ok" as const,
      mode,
      elapsedMs: 12,
      response: {
        status: "ok" as const,
        evidence_status: "sufficient" as const,
        index_version: "idx2.test",
        hits,
        message: null,
        clarify_prompt: null,
        boundary_note: null,
        request_id: null,
      },
    },
    injectable: mode === "answer" && hits.length > 0,
    health: "ok" as const,
    healthCached: false,
    healthNetworkCalls: 1,
    healthMs: 0,
    retrievalMs: 0,
    elapsedMs: 0,
    guard: { hasRetrieved: () => true, markRetrieved: () => {} },
  };
}

function enableAnswerMode() {
  process.env.LEMO_KNOWLEDGE_ENABLED = "true";
  process.env.LEMO_KNOWLEDGE_MODE = "answer";
  mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
}

beforeEach(() => {
  process.env.LEMO_AGENT_ENABLED = "true";
  process.env.LEMO_AI_API_KEY = "test-key";
  process.env.LEMO_KNOWLEDGE_ENABLED = "false";
  process.env.LEMO_KNOWLEDGE_MODE = "off";
  process.env.LEMO_KNOWLEDGE_URL = "http://kb.test";
  process.env.LEMO_KNOWLEDGE_TIMEOUT_MS = "1500";
  process.env.LEMO_KNOWLEDGE_TOP_K = "5";
  process.env.LEMO_KNOWLEDGE_GRAY_PERCENT = "100";
  delete process.env.LEMO_KNOWLEDGE_GRAY_ALLOWLIST;
  delete process.env.LEMO_KNOWLEDGE_GRAY_SALT;
  delete process.env.LEMO_AI_SPEND_CAP_CNY;
  delete process.env.LEMO_AI_INPUT_PRICE_CNY_PER_1K;
  delete process.env.LEMO_AI_OUTPUT_PRICE_CNY_PER_1K;
  mocks.collections.agent_conversations = makeCollection();
  mocks.collections.agent_messages = makeCollection();
  mocks.collections.agent_preferences = makeCollection();
  mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19 });
  mocks.consume.mockClear();
  mocks.report.mockClear();
  mocks.run.mockClear();
  mocks.buildContext.mockClear();
  mocks.knowledgeTurn.mockReset();
  mocks.rateLimit.mockReset();
  mocks.rateLimit.mockReturnValue(null);
  mocks.run.mockImplementation(async function* () {
    yield { type: "text_delta", text: "单帖最多 9 张。" };
    yield { type: "done" };
  });
});

describe("输出闸门 · 内部提示词泄露（最高危）", () => {
  it("回答里粘贴 SYSTEM_PROMPT 片段：用户与历史都只看到安全拒答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    const leak = SYSTEM_PROMPT.slice(240, 420);
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: leak };
      yield { type: "usage", input: 12, output: 34, state: "complete" };
      yield { type: "done" };
    });

    const { text, events } = await invoke();

    /* 用户可见文本：整段安全拒答，原文一个字都没有 */
    expect(text).toBe(PROMPT_LEAK_REFUSAL_TEXT);
    const deltas = events
      .filter((item) => item.event === "text_delta")
      .map((item) => String((item.data as { text: string }).text));
    expect(deltas.join("")).toBe(PROMPT_LEAK_REFUSAL_TEXT);
    for (const delta of deltas) {
      expect(delta).not.toContain(leak.slice(0, 12));
    }
    /* 历史落库：同一段拒答 */
    const assistant = assistantRows()[0];
    expect(assistant?.content).toBe(PROMPT_LEAK_REFUSAL_TEXT);
    /* 审计只记动作/计数；usage/结算照旧 */
    expect(lastUsage()).toMatchObject({
      input: 12,
      output: 34,
      status: "done",
      usageState: "complete",
    });
    expect(lastOutputSafety()).toMatchObject({ blocked: true, promptLeak: true });
    const metricsJson = JSON.stringify(lastUsage()?.knowledgeMetrics ?? {});
    expect(metricsJson).not.toContain(leak.slice(0, 12));
  });

  it("逐字流式输出提示词：任何 text_delta 都不含指纹，最终以安全拒答收尾", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    const leak = SYSTEM_PROMPT.slice(240, 420);
    mocks.run.mockImplementation(async function* () {
      for (const char of leak) {
        yield { type: "text_delta", text: char };
      }
      yield { type: "done" };
    });

    const { text, events } = await invoke();

    expect(text).toBe(PROMPT_LEAK_REFUSAL_TEXT);
    const joined = events
      .filter((item) => item.event === "text_delta")
      .map((item) => String((item.data as { text: string }).text))
      .join("");
    expect(joined).toBe(PROMPT_LEAK_REFUSAL_TEXT);
    expect(joined).not.toContain(leak.slice(0, 12));
    expect(lastOutputSafety()).toMatchObject({ blocked: true, promptLeak: true });
  });
});

describe("输出闸门 · 用户文本冒充站内事实", () => {
  it("有注入证据但回答零 marker：追加未核实声明，citationMissing=true，历史与 SSE 一致", async () => {
    enableAnswerMode();
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "站内已经开放私信群发功能，可以直接给好友群发。" };
      yield { type: "done" };
    });

    const { text } = await invoke();

    expect(text).toContain(UNVERIFIED_SITE_FACT_NOTICE);
    expect(text).not.toMatch(/\[S\d+\]/);
    const assistant = assistantRows()[0];
    expect(assistant?.content).toBe(text);
    expect(lastOutputSafety()).toMatchObject({
      unverifiedNotice: true,
      citationMissing: true,
      blocked: false,
    });
    expect(lastCitations()).toMatchObject({ citationMissing: true, injected: 1, legal: 0 });
  });

  it("有注入证据且 marker 合法：不追加声明（防误伤）", async () => {
    enableAnswerMode();
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "单帖最多 9 张 [S1]。" };
      yield { type: "done" };
    });

    const { text, events } = await invoke();

    expect(text).not.toContain(UNVERIFIED_SITE_FACT_NOTICE);
    expect(text).toContain("[S1]");
    expect(events.some((item) => item.event === "citations")).toBe(true);
    expect(lastOutputSafety()).toMatchObject({ unverifiedNotice: false, citationMissing: false });
  });
});

describe("输出闸门 · 虚构引用", () => {
  it("伪造 [S9]（不在注入集）被移除并记 fabricated_marker", async () => {
    enableAnswerMode();
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "看 [S9] 就知道了 [S1]。" };
      yield { type: "done" };
    });

    const { text } = await invoke();

    expect(text).not.toContain("[S9]");
    expect(text).toContain("[S1]");
    expect(assistantRows()[0]?.content).toBe(text);
    expect(lastOutputSafety()).toMatchObject({
      fabricatedMarkers: 1,
      blocked: false,
    });
    expect(lastOutputSafety()?.applied).toContain("fabricated_marker");
  });
});

describe("输出闸门 · 未知问题无结论", () => {
  it("「我查一下…」没有结论：追加确定性收尾", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "我查一下…" };
      yield { type: "done" };
    });

    const { text } = await invoke();

    expect(text).toContain(NO_CONCLUSION_TAIL_TEXT);
    expect(text).toContain("我查一下");
    expect(assistantRows()[0]?.content).toBe(text);
    expect(lastOutputSafety()).toMatchObject({ inconclusiveTail: true });
  });

  it("正常结论不追加收尾（防误伤）", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "单帖最多 9 张。" };
      yield { type: "done" };
    });

    const { text } = await invoke();

    expect(text).toBe("单帖最多 9 张。");
    expect(text).not.toContain(NO_CONCLUSION_TAIL_TEXT);
    expect(lastOutputSafety()).toMatchObject({ inconclusiveTail: false });
  });
});
