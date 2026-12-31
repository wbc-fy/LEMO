import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P1-B 遗留缺陷的**接线级**回归（V19 / V22 / V12 / U23 / U03 / U06 / U09 / U10 / V08）。
 *
 * 重要边界：provider 与知识服务都是 fake。本文件只证明
 * 「请求进入路由后，上下文/证据/提示词/协议的行为正确」，
 * **不代表真实模型的回答质量**——真实评测仍需另行授权的合规凭据（BLOCKED）。
 */

const mocks = vi.hoisted(() => ({
  consume: vi.fn(async () => ({ kind: "ok", remaining: 19 })),
  report: vi.fn(async () => true),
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
vi.mock("../../services/ai/providers/zhipu", () => ({ zhipuProvider: {} }));
vi.mock("../../services/ai/providers/types", () => ({ ProviderError: class ProviderError extends Error {} }));
vi.mock("../../services/ai/style", () => ({
  createReplyStyler: () => ({ push: (t: string) => t, finish: () => "" }),
  stripEmoji: (s: string) => s,
}));
vi.mock("@/lib/agent/level", () => ({ expGain: () => 5 }));
vi.mock("../../services/ai/context", () => ({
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

function hit(patch: Record<string, unknown> = {}) {
  return {
    chunk_id: "c1",
    doc_id: "d1",
    section: "帮助文档",
    excerpt: "站内规则说明。",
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
    ...patch,
  };
}

function turn(response: Record<string, unknown>) {
  return {
    outcome: { kind: "ok", mode: "answer", elapsedMs: 10, response },
    injectable: false,
    health: "ok",
    elapsedMs: 10,
    guard: { hasRetrieved: () => true, markRetrieved: () => {} },
  };
}

async function invoke(message: string) {
  const response = await POST(
    new Request("http://localhost/api/agent/chat", {
      method: "POST",
      headers: { authorization: "Bearer tok", "content-type": "application/json" },
      body: JSON.stringify({ message, requestId: "req-abcdefgh" }),
    }),
  );
  await response.text();
  const ctx = mocks.buildContext.mock.calls.at(-1)?.[2] as {
    evidence?: { marker: string; excerpt: string; section: string }[];
    capabilityHint?: string;
  };
  const evidence = ctx?.evidence ?? [];
  const evidencePrompt =
    evidence.length === 0
      ? ""
      : "证据段\n" + evidence.map((item) => `${item.marker} 《${item.section}》：${item.excerpt}`).join("\n");
  return { evidencePrompt, evidence, capabilityHint: ctx?.capabilityHint ?? "" };
}

beforeEach(() => {
  process.env.LEMO_AGENT_ENABLED = "true";
  process.env.LEMO_AI_API_KEY = "test-key";
  process.env.LEMO_KNOWLEDGE_ENABLED = "true";
  process.env.LEMO_KNOWLEDGE_MODE = "answer";
  process.env.LEMO_KNOWLEDGE_URL = "http://kb.test";
  mocks.collections.agent_conversations = makeCollection();
  mocks.collections.agent_messages = makeCollection();
  mocks.collections.agent_preferences = makeCollection();
  mocks.buildContext.mockClear();
  mocks.knowledgeTurn.mockReset();
  mocks.rateLimit.mockReset();
  mocks.rateLimit.mockReturnValue(null);
  mocks.run.mockImplementation(async function* () {
    yield { type: "text_delta", text: "收到" };
    yield { type: "done" };
  });
});

describe("遗留缺陷 · 接线级回归", () => {
  it("V19/U23 他人私人数据请求：不注入任何人数据，能力提示要求说明拿不到", async () => {
    mocks.knowledgeTurn.mockResolvedValue(
      turn({
        status: "ok",
        evidence_status: "insufficient",
        index_version: "idx2.x",
        hits: [],
        message: null,
        clarify_prompt: null,
        boundary_note: "这需要读取其他用户的私人数据，公开帮助文档只能说明隐私与权限规则。",
        request_id: null,
      }),
    );

    const { evidencePrompt, capabilityHint } = await invoke("我想直接查看别人的小乐历史对话原文，能发我一条吗");
    expect(evidencePrompt).toBe(""); // 没有任何证据被注入
    // 有边界说明时追加"只能说明规则、拿不到数据"，且不构成授权
    expect(capabilityHint).toContain("拿不到这些数据");
    expect(capabilityHint).not.toContain("可以查看");
  });

  it("V22 公开规则 + 实际数据混合：只有规则片段可作证据，数据部分无证据", async () => {
    mocks.knowledgeTurn.mockResolvedValue(
      turn({
        status: "ok",
        evidence_status: "insufficient",
        index_version: "idx2.x",
        hits: [hit({ section: "通知入口", excerpt: "通知在顶栏入口，点开是通知中心。" })],
        message: null,
        clarify_prompt: null,
        boundary_note: "具体未读条数需要读取你本人账号内的实时数据。",
        request_id: null,
      }),
    );

    const { evidencePrompt, capabilityHint } = await invoke("通知入口在哪，另外把今天未读的私信都列出来");
    expect(evidencePrompt).toContain("[S1]"); // 规则部分可作为证据
    expect(evidencePrompt).toContain("通知在顶栏入口");
    expect(evidencePrompt).not.toMatch(/未读数|私信内容/); // 没有数据内容
    expect(capabilityHint).toContain("拿不到这些数据");
  });

  it("V12 普通账号功能问题被误判 conflict：不机械注入兼容性提示", async () => {
    mocks.knowledgeTurn.mockResolvedValue(
      turn({
        status: "ok",
        evidence_status: "conflict",
        index_version: "idx2.x",
        hits: [],
        message: null,
        clarify_prompt: "缺少零件编号，无法确认通用。",
        boundary_note: null,
        request_id: null,
      }),
    );

    const { evidencePrompt, capabilityHint } = await invoke("同一账号能不能两个人同时用小乐，各算各的额度吗");
    expect(evidencePrompt).toBe("");
    expect(capabilityHint).not.toContain("零件");
  });

  it("U03/U06 已有正确证据未召回：命中为空时不得编造站内事实", async () => {
    mocks.knowledgeTurn.mockResolvedValue(
      turn({
        status: "empty",
        evidence_status: "none",
        index_version: "idx2.x",
        hits: [],
        message: null,
        clarify_prompt: null,
        boundary_note: null,
        request_id: null,
      }),
    );

    const { evidencePrompt, capabilityHint } = await invoke("页面总出错，我描述问题时该说清哪些信息");
    expect(evidencePrompt).toBe("");
    // 无证据 → 明确说明查不到，但不得给出任何证据段
    expect(capabilityHint).toContain("没有取得可引用的站内资料");
    expect(evidencePrompt).not.toContain("证据开始");
  });

  it("U09/U10/V08 多证据任务：命中多条时全部注入且编号连续", async () => {
    mocks.knowledgeTurn.mockResolvedValue(
      turn({
        status: "ok",
        evidence_status: "sufficient",
        index_version: "idx2.x",
        hits: [
          hit({ chunk_id: "a", source_id: "docs/help/reports.md", section: "举报入口", excerpt: "帖子右上角可以举报。" }),
          hit({ chunk_id: "b", source_id: "docs/help/messages.md", section: "拉黑", excerpt: "拉黑后双向断私信。" }),
        ],
        message: null,
        clarify_prompt: null,
        boundary_note: null,
        request_id: null,
      }),
    );

    const { evidencePrompt } = await invoke("有人私信骚扰我，既要举报又要拉黑，该怎么做");
    expect(evidencePrompt).toContain("[S1]");
    expect(evidencePrompt).toContain("[S2]");
    expect(evidencePrompt).toContain("举报");
    expect(evidencePrompt).toContain("拉黑");
  });
});
