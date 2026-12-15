import business from "../../src/lib/public-business.json";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P2-C/D 集成测试：**真实调用 Agent 路由**，验证接线、上下文、证据注入与协议行为。
 *
 * 说明：provider 与 PB 都是 fake —— 这些用例只证明"接线/上下文/证据/协议"正确，
 * **不代表真实模型回答质量**（真实评测需另行授权的合规凭据，仍为 BLOCKED）。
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
vi.mock("@/lib/agent/providers/types", () => ({ ProviderError: class ProviderError extends Error {} }));
vi.mock("@/lib/agent/style", () => ({
  createReplyStyler: () => ({ push: (t: string) => t, pending: () => "", finish: () => "" }),
  stripEmoji: (s: string) => s,
}));
vi.mock("@/lib/agent/level", () => ({ expGain: () => 5 }));

// 上下文：记录调用参数，返回可断言的 messages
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

// 知识回合：默认跳过（off），用例按需覆盖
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
    body: JSON.stringify({ message: "发布笔记的图片有哪些限制", requestId: "req-abcdefgh", ...body }),
  });
}

/** 断言 SSE 中某事件出现次数 / 取最后一次 data */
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
  const ctx = mocks.buildContext.mock.calls.at(-1)?.[2] as {
    evidence?: { marker: string; excerpt: string; section: string }[];
    capabilityHint?: string;
  };
  return {
    response,
    ...parsed,
    evidence: ctx?.evidence ?? [],
    capabilityHint: ctx?.capabilityHint ?? "",
  };
}

const hit = {
  chunk_id: "c1",
  doc_id: "d1",
  section: "图片数量",
  excerpt: `单帖最多 ${business.maxPhotos} 张图片。`,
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
    /* 路由会把这些字段写进 knowledgeMetrics 并过严格清洗；给 0 保证
       "子耗时不大于父耗时"的测试内自洽（真实值由 runKnowledgeTurn 提供）。 */
    healthCached: false,
    healthNetworkCalls: 1,
    healthMs: 0,
    retrievalMs: 0,
    elapsedMs: 0,
    guard: { hasRetrieved: () => true, markRetrieved: () => {} },
  };
}

beforeEach(() => {
  process.env.LEMO_AGENT_ENABLED = "true";
  process.env.LEMO_AI_API_KEY = "test-key";
  process.env.LEMO_KNOWLEDGE_ENABLED = "false";
  process.env.LEMO_KNOWLEDGE_MODE = "off";
  // 配置解析需要可信地址与预期值（否则 enabled 恒为 false）
  process.env.LEMO_KNOWLEDGE_URL = "http://kb.test";
  process.env.LEMO_KNOWLEDGE_TIMEOUT_MS = "1500";
  process.env.LEMO_KNOWLEDGE_TOP_K = "5";
  /* 灰度默认 100%（旧行为）；用例按需覆盖，避免跨用例串味。 */
  process.env.LEMO_KNOWLEDGE_GRAY_PERCENT = "100";
  delete process.env.LEMO_KNOWLEDGE_GRAY_ALLOWLIST;
  delete process.env.LEMO_KNOWLEDGE_GRAY_SALT;
  /* 费用上限默认关闭；避免宿主 .env 把整批用例变成 503。 */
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
  mocks.run.mockImplementation(async function* () {
    yield { type: "text_delta", text: "最多 9 张 [S1]。" };
    yield { type: "done" };
  });
  mocks.buildContext.mockClear();
  mocks.knowledgeTurn.mockClear();
  mocks.report.mockClear();
  mocks.run.mockClear();
  mocks.rateLimit.mockReset();
  mocks.rateLimit.mockReturnValue(null);
});

describe("P2-C 接线：off / shadow / answer", () => {
  it("off：完全不触发知识回合，上下文不带证据", async () => {
    const { events } = await invoke();
    expect(mocks.knowledgeTurn).not.toHaveBeenCalled();
    const { evidence } = await invoke();
    expect(evidence).toEqual([]);
    expect(events.some((item) => item.event === "knowledge_status")).toBe(false);
  });

  it("shadow：允许检索并上报指标，但不注入上下文", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "shadow";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("shadow"));

    const { events } = await invoke();
    expect(mocks.knowledgeTurn).toHaveBeenCalledTimes(1);
    const { evidence } = await invoke();
    expect(evidence).toEqual([]); // 不污染生成上下文
    const status = events.find((item) => item.event === "knowledge_status");
    expect(status?.data).toMatchObject({ mode: "shadow", hits: 1 });
  });

  it("answer：把授权证据注入上下文并给出引用能力提示", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));

    const { events, evidence, capabilityHint } = await invoke();
    expect(evidence.map((item) => item.marker)).toEqual(["[S1]"]);
    expect(evidence[0].excerpt).toContain(`${business.maxPhotos} 张图`);
    expect(capabilityHint).toContain("不要编造");
    expect(capabilityHint).toContain("拿不到这些数据");
    expect(events.some((item) => item.event === "knowledge_status")).toBe(true);
  });

  it("answer：命中不在授权白名单时不注入任何证据", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(
      knowledgeOk("answer", [{ ...hit, source_id: "docs/help/not-authorized.md" }]),
    );

    await invoke();
    const { evidence } = await invoke();
    expect(evidence).toEqual([]);
  });

  it("answer + conflict 空命中：不注入、不机械展示兼容性提示", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    const base = knowledgeOk("answer", []);
    mocks.knowledgeTurn.mockResolvedValue({
      ...base,
      outcome: {
        ...base.outcome,
        response: { ...base.outcome.response, evidence_status: "conflict" },
      },
    });

    await invoke();
    const { evidence } = await invoke();
    expect(evidence).toEqual([]);
  });

  it("知识回合失败：照常生成，不影响结算与额度", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue({
      outcome: { kind: "failed", mode: "answer", reason: "timeout", elapsedMs: 1500 },
      injectable: false,
      health: "ok",
      elapsedMs: 1500,
      guard: { hasRetrieved: () => true, markRetrieved: () => {} },
    });

    const { events } = await invoke();
    expect(events.some((item) => item.event === "text_delta")).toBe(true);
    expect(mocks.report).toHaveBeenCalled();
    const status = events.find((item) => item.event === "knowledge_status");
    expect(status?.data).toMatchObject({ mode: "answer", outcome: "timeout" });
  });
});

describe("P2-D 协议：引用与预算", () => {
  it("非法引用编号在推流前被替换，不会先发后删", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "看这个 [S9] 就知道了" };
      yield { type: "done" };
    });

    const { text } = await invoke();
    expect(text).not.toContain("[S9]");
    expect(text).toContain("来源略");
  });

  it("跨 chunk 的合法引用（[S 与 1] 被切开）仍能正确输出", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "根据 [S" };
      yield { type: "text_delta", text: "1] 那是 9 张" };
      yield { type: "done" };
    });

    const { text } = await invoke();
    expect(text).toContain("[S1]");
    // 不允许出现任何悬空/被切开的引用片段
    expect(text.replace("[S1]", "")).not.toMatch(/\[S\d*\]?/);
  });

  it("落库正文与用户收到的正文一致", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "答案 [S1]" };
      yield { type: "done" };
    });

    const { text } = await invoke();
    const create = mocks.collections.agent_messages.create as unknown as ReturnType<typeof vi.fn>;
    const assistant = create.mock.calls
      .map((call) => call[0] as Record<string, unknown>)
      .find((row) => row.role === "assistant");
    expect(assistant?.content).toBe(text);
  });
});

describe("P2 确定性回答与引用后置校验", () => {
  it("固定站内问题命中：直接输出固定答案，不调 provider，按真实零 token 结算", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));

    const { events, text } = await invoke({ message: "发布笔记最多能放几张图片？" });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(text).toContain(`${business.maxPhotos} 张图片`);
    expect(text).not.toContain("MB"); // 本轮只引用数量，不附带未引用的容量
    expect(text).toContain("[S1]");

    const citations = events.find((item) => item.event === "citations");
    expect(citations?.data).toMatchObject({
      citations: [expect.objectContaining({ marker: "S1", sourceId: "docs/help/publish-note.md" })],
    });
    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ input: 0, output: 0, status: "done", usageState: "complete" }),
    );
  });

  it("固定问法但本轮无证据：回落模型，不凭空回答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer", []));

    const { text, events } = await invoke({ message: "发布笔记最多能放几张图片？" });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    // 没有注入证据时白名单为空：模型即使写了 [S1] 也不会被冒充成来源。
    expect(text).toContain("（来源略）");
    expect(text).not.toContain("[S1]");
    expect(text).not.toContain("单张图片上限 5MB");
    // 零证据不成立 citationMissing：没有可补挂的来源，也不发缺失事件
    expect(events.some((item) => item.event === "citation_missing")).toBe(false);
    expect(events.some((item) => item.event === "citations")).toBe(false);
  });

  it("非固定问法即使命中同来源证据也回落模型", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));

    await invoke({ message: "发布笔记最多几张图，顺便说说拍摄技巧" });
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it("shadow 模式不触发确定性回答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "shadow";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("shadow"));

    const { text } = await invoke({ message: "发布笔记最多能放几张图片？" });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(text).toContain("[S1]");
  });

  it("注入证据但模型没写编号：只记 citationMissing 并在 SSE 标记，不伪造/不补挂来源", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "单帖最多 9 张。" };
      yield { type: "done" };
    });

    const { events, text } = await invoke({ message: "发布笔记最多几张图，顺便说说拍摄技巧" });
    expect(events.some((item) => item.event === "citations")).toBe(false);
    /* 零引用只报告，不在服务端补编号：正文里不能凭空出现 [S#]。 */
    expect(text).not.toMatch(/\[S\d+\]/);
    expect(text).not.toContain("（来源略）");
    const missing = events.find((item) => item.event === "citation_missing");
    expect(missing?.data).toMatchObject({ injected: 1, legal: 0, invalid: 0 });
    const reportCalls = mocks.report.mock.calls as unknown as [
      string,
      string,
      { knowledgeMetrics?: { citations?: { citationMissing?: boolean; injected?: number; legal?: number; emittedSources?: number; eventSent?: boolean } } },
    ][];
    const payload = reportCalls.at(-1)?.[2];
    expect(payload?.knowledgeMetrics?.citations).toMatchObject({
      injected: 1,
      legal: 0,
      emittedSources: 0,
      eventSent: false,
      citationMissing: true,
    });
  });

  it("已有合法编号：不重复补挂，也不发 citation_missing", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "单帖最多 9 张 [S1]。" };
      yield { type: "done" };
    });

    const { events, text } = await invoke({ message: "发布笔记最多几张图，顺便说说拍摄技巧" });
    expect(text.match(/\[S1\]/g)).toHaveLength(1);
    const citations = events.find((item) => item.event === "citations");
    expect(citations?.data).toMatchObject({
      citations: [expect.objectContaining({ marker: "S1", sourceId: "docs/help/publish-note.md" })],
    });
    expect(events.some((item) => item.event === "citation_missing")).toBe(false);
  });

  it("证据不相关（本轮未引用）：不补挂未使用来源，SSE 不冒充引用", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(
      knowledgeOk("answer", [
        hit,
        { ...hit, chunk_id: "c2", section: "单张大小", excerpt: "单张图片上限 5MB。" },
      ]),
    );
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "单帖最多 9 张 [S1]。" };
      yield { type: "done" };
    });

    const { events, text } = await invoke({ message: "发布笔记图片有什么限制，顺便说说拍摄技巧" });
    // S2 虽被注入，但正文没有引用它：不得补挂，也不得出现在 citation 事件里
    expect(text).not.toContain("[S2]");
    const citations = events.find((item) => item.event === "citations");
    expect(citations?.data).toMatchObject({
      citations: [expect.objectContaining({ marker: "S1" })],
    });
    expect(events.some((item) => item.event === "citation_missing")).toBe(false);
  });

  it("只把实际使用过的编号变成来源：未使用证据不冒充引用", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(
      knowledgeOk("answer", [
        hit,
        { ...hit, chunk_id: "c2", section: "单张大小", excerpt: "单张图片上限 5MB。" },
      ]),
    );
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "单张图片上限 5MB [S2]。" };
      yield { type: "done" };
    });

    const { events } = await invoke({ message: "发布笔记图片有什么限制，顺便说说拍摄技巧" });
    const citations = events.find((item) => item.event === "citations");
    expect(citations?.data).toMatchObject({
      citations: [expect.objectContaining({ marker: "S2", section: "单张大小" })],
    });
    const reportCalls = mocks.report.mock.calls as unknown as [
      string,
      string,
      { knowledgeMetrics?: { citations?: { unused?: number; emittedSources?: number } } },
    ][];
    const payload = reportCalls.at(-1)?.[2];
    expect(payload?.knowledgeMetrics?.citations).toMatchObject({ unused: 1, emittedSources: 1 });
  });
});

describe("P2 确定性复核：复验 rev-001 / rev-002 零 Provider 调用", () => {
  const limitsHit = (section: string, excerpt: string) => ({
    ...hit,
    chunk_id: `c-limit-${section}`,
    doc_id: "d-limit",
    section,
    excerpt,
    source_id: "docs/help/agent-limits.md",
  });

  it("rev-001 重发未答完的问题：命中并发规则，零调用且要点齐全", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(
      knowledgeOk("answer", [
        limitsHit("并发", "同一账号同一时间只能有一个问题在回答，全站最多 2 个。忙的时候会提示稍等。"),
      ]),
    );

    const { text, events } = await invoke({
      message: "上一个问题还没答完，我现在再点一次发送，会怎么样？",
    });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(text).toContain("同一账号同一时间只能有 1 个问题在回答");
    expect(text).toContain("全站最多 2 个");
    expect(text).toContain("小乐正在忙，稍等一下再问");
    expect(text).not.toContain("排队");
    expect(text).not.toContain("可以同时回答两个问题");
    expect(text).toContain("[S1]");
    expect(events.find((item) => item.event === "citations")?.data).toMatchObject({
      citations: [expect.objectContaining({ marker: "S1", sourceId: "docs/help/agent-limits.md" })],
    });
    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ input: 0, output: 0, status: "done", usageState: "complete" }),
    );
  });

  it("rev-002 额度用光第 21 次：命中每日额度规则，零调用且要点齐全", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(
      knowledgeOk("answer", [
        limitsHit("每日额度", "每人每天 20 次提问，全站每天 100 次，按北京时间零点切日（默认配置）。"),
      ]),
    );

    const { text } = await invoke({
      message: "今天提问次数用光了，第 21 次会怎样？明天什么时候恢复？",
    });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(text).toContain("每人每天 20 次");
    expect(text).toContain("全站每天 100 次");
    expect(text).toContain("北京时间零点");
    expect(text).toContain("今日提问额度已用完");
    expect(text).not.toContain("额度用光后还能继续提问");
    expect(text).toContain("[S1]");
    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ input: 0, output: 0, status: "done", usageState: "complete" }),
    );
  });

  it("无证据提示只否定帮助文档证据，不否定 find_part_fits", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer", []));

    const { capabilityHint } = await invoke();
    expect(capabilityHint).toContain("find_part_fits");
    expect(capabilityHint).not.toContain("型号兼容性");
    expect(capabilityHint).not.toContain("站内检索尚未接上");
    expect(capabilityHint).toContain("现有公开资料查不到");
  });
});

describe("P2-C 回归：不触发检索的路径", () => {
  it("限流拒绝不触发知识回合", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.rateLimit.mockReturnValue(
      new Response(JSON.stringify({ ok: false, error: "请求过于频繁，请稍后再试" }), { status: 429 }),
    );

    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(mocks.knowledgeTurn).not.toHaveBeenCalled();
  });

  it("重复请求（409）不触发检索", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19, duplicate: true });

    const { response } = await invoke();
    expect(response.status).toBe(409);
    expect(mocks.knowledgeTurn).not.toHaveBeenCalled();
  });

  it("额度耗尽（400）不触发检索", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.consume.mockResolvedValue({ kind: "quota", message: "今日额度已用完" });

    const { response } = await invoke();
    expect(response.status).toBe(400);
    expect(mocks.knowledgeTurn).not.toHaveBeenCalled();
  });

  it("纯计算任务照常走工具链（知识检索不阻断工具结果）", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer", []));
    mocks.run.mockImplementation(async function* () {
      yield { type: "tool_result", name: "calculate_scale", result: { modelLengthMm: 125 } };
      yield { type: "text_delta", text: "大约 125 毫米" };
      yield { type: "done" };
    });

    const { events } = await invoke({ message: "1/144 的 18 米有多长" });
    const tool = events.find((item) => item.event === "tool_result");
    expect(tool?.data).toMatchObject({ name: "calculate_scale" });
  });

  it("确定性结论丢弃前置正文：text_suppressed 只进服务端日志，不进 SSE 事件集", async () => {
    mocks.run.mockImplementation(async function* () {
      yield { type: "tool_start", name: "find_part_fits", args: '{"kit":"MG-UC-01"}' };
      yield { type: "tool_result", name: "find_part_fits", result: { status: "ok", conclusion: "站内公开适配记录结论。" } };
      yield { type: "text_suppressed", reason: "deterministic_conclusion", chars: 11 };
      yield { type: "text_delta", text: "站内公开适配记录结论。" };
      yield { type: "done" };
    });
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { events, text } = await invoke({ message: "MG 独角兽能用浮游炮改件吗" });

      /* 用户可见正文只有确定性结论：被丢弃的前置正文一个字都不出现 */
      expect(text).toBe("站内公开适配记录结论。");
      /* 客户端事件集不变：没有新增/透传 text_suppressed */
      expect(events.some((item) => item.event.includes("suppress"))).toBe(false);
      expect(events.map((item) => item.event)).toEqual(
        expect.arrayContaining(["start", "tool_start", "tool_result", "text_delta", "done"])
      );
      /* 诊断标记落到服务端日志（含字符数，不含模型正文内容） */
      const logs = spy.mock.calls.map((call) => String(call[0])).join("\n");
      expect(logs).toContain("丢弃模型前置正文");
      expect(logs).toContain("chars=11");
    } finally {
      spy.mockRestore();
    }
  });
});

/** 2026-12-14：按账号灰度的路由接线（单元分桶在 knowledge-config-gray.test.ts）。 */
function lastKnowledgeMetrics(): Record<string, unknown> | undefined {
  const usage = mocks.report.mock.calls.at(-1)?.[2] as
    | { knowledgeMetrics?: Record<string, unknown> }
    | undefined;
  return usage?.knowledgeMetrics;
}

describe("按账号灰度（answer 降级）", () => {
  it("0%：不检索、不注入，但聊天继续；metrics 记录 grayDenied", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    process.env.LEMO_KNOWLEDGE_GRAY_PERCENT = "0";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));

    const { events, evidence } = await invoke();
    expect(mocks.knowledgeTurn).not.toHaveBeenCalled();
    expect(evidence).toEqual([]);
    expect(events.some((item) => item.event === "text_delta")).toBe(true);
    expect(lastKnowledgeMetrics()).toMatchObject({
      mode: "answer",
      skipReason: "gray_denied",
      grayCohort: "denied",
      grayDenied: true,
    });
  });

  it("allowlist 优先：0% 也放行指定 uid，并注入证据", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    process.env.LEMO_KNOWLEDGE_GRAY_PERCENT = "0";
    process.env.LEMO_KNOWLEDGE_GRAY_ALLOWLIST = "u_demo_0000001";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));

    const { evidence } = await invoke();
    expect(mocks.knowledgeTurn).toHaveBeenCalledTimes(1);
    expect(evidence.map((item) => item.marker)).toEqual(["[S1]"]);
    expect(lastKnowledgeMetrics()).toMatchObject({
      grayCohort: "allowlist",
      grayDenied: false,
    });
  });

  it("shadow 不受灰度影响：0% 仍然检索，只是不注入", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "shadow";
    process.env.LEMO_KNOWLEDGE_GRAY_PERCENT = "0";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("shadow"));

    const { evidence } = await invoke();
    expect(mocks.knowledgeTurn).toHaveBeenCalledTimes(1);
    expect(evidence).toEqual([]);
    expect(lastKnowledgeMetrics()?.grayCohort).toBeUndefined();
  });
});

/** 2026-12-14：费用上限必须在扣额度/调模型之前拦截（注入 fake 汇总响应）。 */
describe("费用上限（调用前拦截）", () => {
  it("当日估算超限：429，且不扣额度、不调模型", async () => {
    process.env.LEMO_AI_SPEND_CAP_CNY = "1";
    process.env.LEMO_AI_INPUT_PRICE_CNY_PER_1K = "0.1";
    process.env.LEMO_AI_OUTPUT_PRICE_CNY_PER_1K = "0.2";
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: true, date: "2026-12-14", inputTokens: 100_000, outputTokens: 0, requests: 5 }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const response = await POST(request());
      expect(response.status).toBe(429);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("spend_cap_exceeded");
      expect(mocks.consume).not.toHaveBeenCalled();
      expect(mocks.run).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("汇总响应缺字段：503 fail-closed（不按 0 处理）", async () => {
    process.env.LEMO_AI_SPEND_CAP_CNY = "10";
    process.env.LEMO_AI_INPUT_PRICE_CNY_PER_1K = "0.1";
    process.env.LEMO_AI_OUTPUT_PRICE_CNY_PER_1K = "0.2";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("spend_unconfirmed");
      expect(mocks.consume).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** 2026-12-14：回滚第一层钩子（LEMO_AGENT_ENABLED=false 必须在鉴权/扣额度前 503）。 */
describe("回滚开关", () => {
  it("LEMO_AGENT_ENABLED=false：chat 直接 503，不扣额度、不调模型", async () => {
    process.env.LEMO_AGENT_ENABLED = "false";
    const response = await POST(request());
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toContain("尚未开放");
    expect(mocks.consume).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });
});
