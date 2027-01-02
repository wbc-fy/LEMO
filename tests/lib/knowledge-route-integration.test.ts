import "../fixtures/emptyKitReviews";
import * as thumbnails from "@/lib/knowledge/kit-thumbnails";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P2-C/D 集成测试：**真实调用 Agent 路由**，验证接线、上下文、证据注入与协议行为。
 *
 * 说明：provider 与 PB 都是 fake —— 这些用例只证明"接线/上下文/证据/协议"正确，
 * **不代表真实模型回答质量**（真实评测需另行授权的合规凭据，仍为 BLOCKED）。
 */

const mocks = vi.hoisted(() => ({
  consume: vi.fn(),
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
  createReplyStyler: () => ({ push: (t: string) => t, pending: () => "", finish: () => "" }),
  stripEmoji: (s: string) => s,
}));
vi.mock("@/lib/agent/level", () => ({ expGain: () => 5 }));

// 上下文：记录调用参数，返回可断言的 messages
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
    body: JSON.stringify({ message: "发布笔记最多几张图", requestId: "req-abcdefgh", ...body }),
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
  excerpt: "单帖最多 9 张图。",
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
    elapsedMs: 12,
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
  mocks.collections.agent_conversations = makeCollection();
  mocks.collections.agent_messages = makeCollection();
  mocks.collections.agent_preferences = makeCollection();
  mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19 });
  mocks.run.mockImplementation(async function* () {
    yield { type: "text_delta", text: "最多 9 张 [S1]。" };
    yield { type: "done" };
  });
  mocks.buildContext.mockClear();
  mocks.knowledgeTurn.mockClear();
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
    expect(evidence[0].excerpt).toContain("9 张图");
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

  it("加载缩略图失败也发送已校验的引用，落库并结算后释放并发槽", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.knowledgeTurn.mockResolvedValue(knowledgeOk("answer"));
    mocks.report.mockClear();
    const enrich = vi.spyOn(thumbnails, "addKitThumbnail").mockRejectedValueOnce(new Error("offline"));
    try {
      const { events, text } = await invoke();
      expect(enrich).toHaveBeenCalledOnce();
      expect(events.slice(-2).map(item => item.event)).toEqual(["citations", "done"]);
      expect(JSON.stringify(events)).not.toContain("indexVersion");
      expect(mocks.collections.agent_messages.create).toHaveBeenCalledWith(
        expect.objectContaining({ content: text, role: "assistant" }),
      );
      expect(mocks.report).toHaveBeenCalledOnce();
      expect((await invoke({ requestId: "req-follow-up" })).response.status).toBe(200);
    } finally {
      enrich.mockRestore();
    }
  });

  it("迟到的结算完成前不发 done，同一请求重试不能再扣额度", async () => {
    let finish!: (ok: boolean) => void;
    const pending = new Promise<boolean>(resolve => { finish = resolve; });
    mocks.consume.mockClear();
    mocks.report.mockClear().mockReturnValueOnce(pending);
    const response = await POST(request());
    let closed = false;
    const body = response.text().then(raw => { closed = true; return parseSse(raw); });
    try {
      await vi.waitFor(() => expect(mocks.report).toHaveBeenCalledOnce());
      expect(closed).toBe(false);
      expect((await POST(request())).status).toBe(409);
      expect(mocks.consume).toHaveBeenCalledOnce();
    } finally {
      finish(true);
    }
    expect((await body).events.at(-1)?.event).toBe("done");
    expect(mocks.report).toHaveBeenCalledOnce();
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
});

it("推荐经模型主动筛选，模型指定并实际引用的档案决定卡片，工具原始候选不下发", async () => {
  vi.stubEnv("LEMO_KNOWLEDGE_ENABLED","true");
  vi.stubEnv("LEMO_KNOWLEDGE_MODE","answer");
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND","public");
  vi.stubEnv("LEMO_PB_SERVER_URL","http://pb.test");
  const hg = {id:"bandai002304000",brand:"万代",name:"HGCE 自由高达",grade:"HG",productType:"拼装",priceJpy:"2200",scale:"1/144",updated:"1"};
  const items=[hg,{...hg,id:"bandai002304001",name:"HG 扎古",priceJpy:""}];
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({items,totalItems:items.length})));
  vi.stubEnv("LEMO_AI_PROVIDER","deepseek");
  const deepseek=await import("../../services/ai/providers/deepseek");
  const mock=vi.spyOn(deepseek,"createDeepSeekProvider").mockReturnValue({
    async *complete(){yield {kind:"text",text:"PICK=S2\n我首选 HG 扎古 [S2]，对比自由 [S1]，无效 [S8]"}}
  });
  mocks.run.mockImplementationOnce(async function*({publicTools,provider}: {publicTools: import("@/lib/agent/registry").RegisteredTool[];provider:import("../../services/ai/providers/types").AgentProvider}) {
    for (const [name,args] of [["search_models",{groups:[{grade:"HG"}]}],["compare_models",{keys:["K1","K2"],online:false,recommend:true}]] as const) {
      yield {type:"tool_start",name};
      yield {type:"tool_result",name,result:await publicTools.find(t=>t.name===name)!.run(args)};
    }

    for await(const ev of provider.complete({messages:[{role:"system",content:"SYS"}],tools:[]},AbortSignal.timeout(1000))) {
      if(ev.kind==="text")yield {type:"text_delta",text:ev.text};
    }
    yield {type:"done"};
  });
  try {
    const {text,events}=await invoke({message:"我想要入门推荐一款hg"});
    expect(text).toContain("HG 扎古 [S2]");
    expect(text).not.toContain("[S8]");
    expect(events.some(e=>e.event==="tool_result")).toBe(false);
    expect(events.find(e=>e.event==="citations")?.data).toMatchObject({citations:[{href:"/kits/"+hg.id,section:"对比款"},{href:"/kits/"+items[1].id,section:"小乐推荐"}]});
  } finally {mock.mockRestore();vi.unstubAllGlobals();vi.unstubAllEnvs();}
});

it("联网单款走真实编排和 SSE，只把已核对的模型库档案发为小乐推荐", async () => {
  vi.stubEnv("LEMO_KNOWLEDGE_ENABLED", "true");
  vi.stubEnv("LEMO_KNOWLEDGE_MODE", "answer");
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND", "public");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  vi.stubEnv("LEMO_AI_PROVIDER", "deepseek");
  vi.stubEnv("LEMO_AGENT_TAG_FIRST", "1");
  vi.stubEnv("LEMO_AGENT_WEB_DISCUSSION", "1");
  vi.stubEnv("LEMO_WEB_SEARCH_URL", "https://search.test/query");
  const kit = { id: "bandai002304000", brand: "万代", name: "HG 扎古", updated: "v1" };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
    url.startsWith("https://search.test")
      ? { results: [{ title: "万代 HG 扎古", url: "https://example.org/product" }] }
      : { items: [kit], totalItems: 1 },
  )));
  const deepseek = await import("../../services/ai/providers/deepseek");
  const replies = [
    { query: "入门拼装模型" },
    { source: 1, brand: kit.brand, name: kit.name },
    { fits: true },
    { same: true },
  ];
  const mock = vi.spyOn(deepseek, "createDeepSeekProvider").mockReturnValue({
    async *complete() {
      yield { kind: "text", text: JSON.stringify(replies.shift()) };
      yield { kind: "finish" };
    },
  });
  const actual = await vi.importActual<typeof import("@/lib/agent/orchestrator")>("@/lib/agent/orchestrator");
  mocks.run.mockImplementationOnce(actual.runAgent);
  try {
    const { text, events } = await invoke({ message: "推荐一款入门拼装模型" });
    expect(text).toBe("万代 HG 扎古 [S1]");
    expect(events.find(e => e.event === "citations")?.data).toMatchObject({
      citations: [{ href: "/kits/" + kit.id, section: "小乐推荐" }],
    });
    expect(JSON.stringify(events)).not.toContain("example.org");
  } finally {
    mock.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("讨论搜索经过真实工具循环和 SSE，网摘不生成站内卡片，不回传搜索词或原始链接", async () => {
  vi.stubEnv("LEMO_KNOWLEDGE_ENABLED", "true");
  vi.stubEnv("LEMO_KNOWLEDGE_MODE", "answer");
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND", "public");
  vi.stubEnv("LEMO_AI_PROVIDER", "deepseek");
  vi.stubEnv("LEMO_AGENT_WEB_DISCUSSION", "1");
  vi.stubEnv("LEMO_WEB_SEARCH_URL", "https://search.test/query");
  const search = vi.fn(async () => Response.json({results:[
    {title:"关节实测",url:"https://example.org/details?private=1",snippet:"个别反馈偏紧"},
  ]}));
  vi.stubGlobal("fetch", search);
  const deepseek = await import("../../services/ai/providers/deepseek");
  const replies = [JSON.stringify({action:"search_web",args:{query:"万代 自由 MG 关节 评测"}}), "PICK=NONE\n有玩家反馈偏紧〔网1〕"];
  const mock = vi.spyOn(deepseek, "createDeepSeekProvider").mockReturnValue({
    async *complete() {
      yield {kind:"text",text:replies.shift()!};
      yield {kind:"finish"};
    },
  });
  const actual = await vi.importActual<typeof import("@/lib/agent/orchestrator")>("@/lib/agent/orchestrator");
  mocks.run.mockImplementationOnce(actual.runAgent);
  try {
    const { text, events } = await invoke({message:"帮我搜一下 MG 自由 2.0 的关节口碑"});
    expect(search).toHaveBeenCalledTimes(1);
    expect(text).toContain("〔网1〕example.org");
    expect(events.some(e=>e.event==="citations")).toBe(false);
    expect(events.find(e=>e.event==="knowledge_status" && (e.data as {tool?:string}).tool==="search_web")?.data)
      .toMatchObject({online:1, hits:0, outcome:"ok"});
    expect(JSON.stringify(events)).not.toMatch(/private=1|万代 自由 MG 关节 评测|个别反馈偏紧/);
  } finally {
    mock.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("识图和展柜按登录身份一次性注入，偏好跨轮使用，原图和展柜字段不进消息表或检索", async () => {
  vi.stubEnv("LEMO_AI_PROVIDER","deepseek");
  vi.stubEnv("LEMO_AI_MODEL","deepseek-flash");
  vi.stubEnv("LEMO_KNOWLEDGE_ENABLED","true");
  vi.stubEnv("LEMO_KNOWLEDGE_MODE","answer");
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND","public");
  const ownerId="u_demo_0000001";
  const physical = {ownerId,modelName:"MG 自由",brand:"万代",status:"stash",price:188,note:"秘密备注",buildLog:["私人日志"],photo:"photo.png"};
  for(const [table,row] of Object.entries({
    owned_models:physical,
    virtual_collectibles:{ownerId,modelName:"虚拟扎古"},
    agent_memories:{ownerId,preference:"我偏好素组"},
  })){
    mocks.collections[table]=makeCollection();
    mocks.collections[table].getList.mockResolvedValue({items:[row],totalItems:1});
  }
  const sharp=(await import("sharp")).default;
  const original=await sharp({create:{width:80,height:80,channels:3,background:"red"}}).withMetadata().jpeg().toBuffer();
  const image="data:image/jpeg;base64,"+original.toString("base64");
  const deepseek=await import("../../services/ai/providers/deepseek");
  const {toWire}=await import("../../services/ai/providers/openai-compat");
  const payloads:string[]=[];
  const spy=vi.spyOn(deepseek,"createDeepSeekProvider").mockReturnValue({
    async *complete(req){
      payloads.push(JSON.stringify(req.messages.map(toWire)));
      yield {kind:"text",text:"识别测试"};
      yield {kind:"usage",input:12,output:5};
      yield {kind:"finish"};
    }
  });
  try{
    const actual=await vi.importActual<typeof import("@/lib/agent/orchestrator")>("@/lib/agent/orchestrator");
    mocks.run.mockImplementationOnce(actual.runAgent);
    const result=await invoke({message:"这盒我有吗？",image,cabinet:{keyword:""},ownerId:"other"});
    expect(result.text).toBe("识别测试");
    expect(mocks.knowledgeTurn).not.toHaveBeenCalled();
    expect(payloads[0]).toContain("image_url");
    expect(payloads[0]).toContain("data:image/jpeg;base64,");
    expect(payloads[0]).not.toContain(image);
    expect(payloads[0]).toContain("我偏好素组");
    expect(payloads[0]).toContain("MG 自由");
    expect(payloads[0]).toContain("堆积中");
    expect(payloads[0]).toContain("虚拟扎古");
    expect(payloads[0]).not.toMatch(/秘密备注|私人日志|photo.png|price|u_demo_0000001/);
    expect(JSON.stringify(mocks.collections.agent_messages.create.mock.calls)).not.toMatch(/base64|MG 自由|偏好素组|虚拟扎古/);
    expect(mocks.collections.owned_models.getList.mock.calls[0][2].fields).toBe("ownerId,brand,modelName,status");
    mocks.run.mockImplementationOnce(actual.runAgent);
    vi.stubEnv("LEMO_KNOWLEDGE_ENABLED","false");
    await invoke({message:"我的爱好是什么？"});
    expect(payloads[1]).toContain("我偏好素组");
    expect(payloads[1]).not.toMatch(/base64|MG 自由|虚拟扎古/);
    expect(mocks.collections.owned_models.getList).toHaveBeenCalledTimes(1);
    mocks.collections.owned_models.getList.mockResolvedValue({items:[{...physical,ownerId:"other"}]});
    expect((await POST(request({cabinet:{keyword:""}}))).status).toBe(503);
    expect(payloads).toHaveLength(2);
  } finally {
    spy.mockRestore();
    for(const name of ["owned_models","virtual_collectibles","agent_memories"])delete mocks.collections[name];
    vi.unstubAllEnvs();
  }
});
it.each([{image:"https://example.org/private.jpg"},{image:"data:image/jpeg;base64,////"},{cabinet:{keyword:"",ownerId:"other"}}])("附件无效时不扣额度 %j",async data=>{
  vi.stubEnv("LEMO_AI_PROVIDER","deepseek");
  vi.stubEnv("LEMO_AI_MODEL","deepseek-flash");
  mocks.consume.mockClear();
  try{
    expect((await POST(request(data))).status).toBe(400);
    expect(mocks.consume).not.toHaveBeenCalled();
  }finally{vi.unstubAllEnvs();}
});
