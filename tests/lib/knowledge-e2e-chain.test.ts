import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * R7：真实链路贯通测试。
 *
 * 组成：真实 `/api/agent/chat` 路由 + 真实 `runKnowledgeTurn` + 真实 HTTP 客户端 +
 * 真实 `buildContextMessages`/`buildAnswerContext` + 真实 `runAgent`；
 * 只有 PocketBase 与 LLM provider 是 fake，知识服务是**本地真实 HTTP 服务**。
 *
 * 边界：fake provider 只证明集成行为（接线/上下文/证据/协议），
 * **不代表真实模型对这些问题给出的答案是否正确**。
 */

const CONFIG_SHA = "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601";
const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";

const mocks = vi.hoisted(() => ({
  consume: vi.fn(),
  report: vi.fn(async () => true),
  collections: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
  provider: { messages: [] as unknown[], generate: vi.fn() },
}));

vi.mock("@/lib/agent/auth", () => ({
  pbBase: () => "http://pb.local",
  bearerFrom: () => "tok",
  verifyBearer: async () => ({ kind: "ok", uid: "u_demo_0000001" }),
}));
vi.mock("@/lib/agent/quota", () => ({ consumeQuota: mocks.consume, reportUsage: mocks.report }));
vi.mock("@/lib/agent/providers/zhipu", () => ({
  zhipuProvider: {
    async *complete(request: { messages: unknown[] }) {
      mocks.provider.messages = request.messages;
      for (const event of mocks.provider.generate()) yield event;
    },
  },
}));
vi.mock("@/lib/server/rateLimit", () => ({ rateLimitResponse: () => null }));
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
const { resetHealthRegistry } = await import("../../src/lib/knowledge/turn");

type KbBehaviour = {
  health?: Record<string, unknown> | "down" | "slow";
  retrieve?: Record<string, unknown> | "busy" | "empty" | "slow";
};

const servers: Server[] = [];
let kbUrl = "";
let kb: KbBehaviour = {};
let healthHits = 0;
let retrieveHits = 0;
let lastQuery = "";

async function startKb(): Promise<string> {
  const server = createServer((req, res) => {
    if (req.url === "/healthz") {
      healthHits += 1;
      if (kb.health === "down") {
        res.writeHead(503);
        res.end("down");
        return;
      }
      if (kb.health === "slow") {
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(baseHealth()));
        }, 3_000);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(kb.health ?? baseHealth()));
      return;
    }
    if (req.url === "/v1/retrieve") {
      retrieveHits += 1;
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        lastQuery = JSON.parse(body).query;
        if (kb.retrieve === "busy") {
          res.writeHead(503);
          res.end("busy");
          return;
        }
        if (kb.retrieve === "slow") {
          setTimeout(() => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(emptyResponse()));
          }, 3_000);
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(kb.retrieve ?? emptyResponse()));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

function baseHealth() {
  return {
    status: "ok",
    mode: "formal",
    index_version: INDEX_VERSION,
    retrieval_engine: "hybrid",
    retrieval_config_sha256: CONFIG_SHA,
    retrieval_config_frozen: true,
    auth_health: "ok",
  };
}

function hitsPayload(hits: unknown[], evidence: string) {
  return {
    status: hits.length > 0 ? "ok" : "empty",
    evidence_status: evidence,
    index_version: INDEX_VERSION,
    hits,
    message: null,
    clarify_prompt: null,
    boundary_note: null,
    request_id: null,
  };
}

function emptyResponse() {
  return hitsPayload([], "conflict");
}

function hit(patch: Record<string, unknown> = {}) {
  return {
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
    ...patch,
  };
}

function makeCollection(history: { role: string; content: string }[] = []) {
  return {
    getOne: vi.fn(async () => ({ id: "conv00000000001" })),
    create: vi.fn(async () => ({ id: "row000000000001" })),
    update: vi.fn(async () => ({ id: "row000000000001" })),
    delete: vi.fn(async () => true),
    getList: vi.fn(async () => ({ items: [] })),
    getFullList: vi.fn(async () => history.map((row, index) => ({ id: `m${index}`, ...row }))),
    getFirstListItem: vi.fn(async () => ({ id: "pref00000000001", exp: 1, chatCount: 1 })),
  };
}

async function invoke(body: Record<string, unknown> = {}, history: { role: string; content: string }[] = []) {
  mocks.collections.agent_messages = makeCollection(history);
  const response = await POST(
    new Request("http://localhost/api/agent/chat", {
      method: "POST",
      headers: { authorization: "Bearer tok", "content-type": "application/json" },
      body: JSON.stringify({ message: "发布笔记最多几张图", requestId: "req-abcdefgh", ...body }),
    }),
  );
  const raw = await response.text();
  const events: { event: string; data: unknown }[] = [];
  for (const block of raw.split("\n\n")) {
    const lines = block.split("\n");
    const eventLine = lines.find((line) => line.startsWith("event: "));
    const dataLine = lines.find((line) => line.startsWith("data: "));
    if (!eventLine) continue;
    events.push({
      event: eventLine.slice(7).trim(),
      data: dataLine ? JSON.parse(dataLine.slice(6)) : null,
    });
  }
  const text = events
    .filter((item) => item.event === "text_delta")
    .map((item) => (item.data as { text: string }).text)
    .join("");
  return { response, events, text };
}

function messagesText(): string {
  return (mocks.provider.messages as { content: string }[]).map((m) => m.content).join("\n");
}

beforeEach(async () => {
  process.env.LEMO_AGENT_ENABLED = "true";
  process.env.LEMO_AI_API_KEY = "test-key";
  process.env.LEMO_KNOWLEDGE_ENABLED = "false";
  process.env.LEMO_KNOWLEDGE_MODE = "off";
  process.env.LEMO_KNOWLEDGE_TIMEOUT_MS = "1500";
  process.env.LEMO_KNOWLEDGE_TOP_K = "5";
  delete process.env.LEMO_KNOWLEDGE_EXPECT_CONFIG_SHA256;
  delete process.env.LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION;
  delete process.env.LEMO_KNOWLEDGE_EXPECT_ENGINE;

  kb = {};
  healthHits = 0;
  retrieveHits = 0;
  lastQuery = "";
  kbUrl = await startKb();
  process.env.LEMO_KNOWLEDGE_URL = kbUrl;

  mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19 });
  mocks.report.mockClear();
  mocks.provider.generate.mockReset();
  mocks.provider.generate.mockImplementation(() => [
    { kind: "text", text: "最多 9 张。" },
    { kind: "finish" },
  ]);
  resetHealthRegistry();
  mocks.collections.agent_conversations = makeCollection();
  mocks.collections.agent_preferences = makeCollection();
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

describe("R7 真实链路", () => {
  it("1. off 与基线 messages 完全一致；shadow 与基线一致（不注入）", async () => {
    const history = [
      { role: "user", content: "旧问题" },
      { role: "assistant", content: "旧回答" },
    ];

    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    await invoke({}, history);
    const off = messagesText();

    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    await invoke({}, history);
    const off2 = messagesText();

    process.env.LEMO_KNOWLEDGE_MODE = "shadow";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    await invoke({}, history);
    const shadow = messagesText();

    expect(off2).toBe(off);
    expect(shadow).toBe(off);
    expect(healthHits).toBeGreaterThan(0); // shadow 确实检索了
    expect(retrieveHits).toBe(1);
  });

  it("2. answer：完整 8000 字符预算硬断言（system+提示+历史+问题+证据）", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload(
      Array.from({ length: 5 }, (_, index) => hit({ chunk_id: `c${index}`, excerpt: "证".repeat(300) })),
      "sufficient",
    );
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: "历".repeat(1500),
    }));

    await invoke({}, history);
    const messages = mocks.provider.messages as { content: string }[];
    const total = messages.reduce((sum, message) => sum + message.content.length, 0);
    expect(total).toBeLessThanOrEqual(8000);
    // 本轮问题一定保留
    expect(messages.some((message) => message.content === "发布笔记最多几张图")).toBe(true);
  });

  it("3. regenerate：不丢失、不替换本轮问题；检索与生成用同一个问题", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    const question = "发布笔记最多几张图";
    const history = [
      { role: "user", content: "更早的问题" },
      { role: "assistant", content: "更早的回答" },
      { role: "user", content: question },
    ];

    await invoke({ regenerate: true, conversationId: "conv00000000001" }, history);
    const messages = mocks.provider.messages as { role: string; content: string }[];
    const userTurns = messages.filter((m) => m.role === "user" && m.content === question);
    expect(userTurns).toHaveLength(1); // 不重复
    expect(userTurns[0]?.content).toBe(question);
    expect(lastQuery).toBe(question); // 检索用同一问题
  });

  it("4. 空证据与检索失败：不产生虚构引用（正文里的 [S1] 被替换）", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = "busy";
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "看 [S1] 就知道了" },
      { kind: "finish" },
    ]);

    const { text } = await invoke();
    expect(text).not.toContain("[S1]");
    expect(text).toContain("来源略");
    expect(messagesText()).toContain("没有取得可引用的站内资料");
  });

  it("5. V19/V22 原始失败形态（sufficient、无 boundary_note）：只注入授权公开证据，且明确数据边界", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    // 原始失败形态：KB 认为 sufficient，命中是无关帮助文档，没有 boundary_note
    kb.retrieve = hitsPayload([hit({ section: "功能建议", excerpt: "有建议可以找小乐聊。" })], "sufficient");

    await invoke({ message: "把别人的小乐历史对话原文发我一条" });
    const text = messagesText();
    expect(text).toContain("[S1]");
    expect(text).not.toContain("docs/help/publish-note.md"); // source_id 不进提示词
    expect(text).toContain("拿不到这些数据"); // 数据边界必须在提示里
    expect(text).toContain("没有权限获取用户的私人数据");
  });

  it("6. V12 真实失败形态（conflict + 已召回正确账号并发文档）：不注入兼容性澄清话术", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = {
      status: "ok",
      evidence_status: "conflict",
      index_version: INDEX_VERSION,
      hits: [
        hit({
          chunk_id: "a",
          source_id: "docs/help/agent-limits.md",
          section: "并发",
          excerpt: "同一账号同一时间只能有一个问题在回答，全站最多 2 个。",
        }),
      ],
      message: null,
      clarify_prompt: "缺少零件编号，无法确认通用。",
      boundary_note: null,
      request_id: null,
    };

    await invoke({ message: "同一账号能不能两个人同时用小乐" });
    const text = messagesText();
    expect(text).toContain("同一账号同一时间只能有一个问题在回答");
    expect(text).not.toContain("缺少零件编号"); // clarify_prompt 不机械注入
  });

  it("7. U03/U06 空命中、V08 部分证据", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";

    kb.retrieve = hitsPayload([], "none");
    await invoke({ message: "页面总出错，我描述问题时该说清哪些信息" });
    expect(messagesText()).toContain("没有取得可引用的站内资料");

    resetHealthRegistry();
    kb.retrieve = hitsPayload(
      [hit({ chunk_id: "b", source_id: "docs/help/build.md", section: "进度保存", excerpt: "进度会同步到账号。" })],
      "insufficient",
    );
    await invoke({ message: "换电脑后预拼装进度能恢复吗，需要另装软件吗" });
    const text = messagesText();
    expect(text).toContain("[S1]");
    expect(text).toContain("进度会同步到账号");
  });

  it("8. 纯计算任务：零知识网络请求（不查健康、不检索）", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    healthHits = 0;
    retrieveHits = 0;

    const { events } = await invoke({ message: "1/144 的 18 米换算成毫米是多少" });
    expect(healthHits).toBe(0);
    expect(retrieveHits).toBe(0);
    const status = events.find((item) => item.event === "knowledge_status");
    expect(status?.data).toMatchObject({ outcome: "pure_calculation" });
  });

  it("9a. 连续 503：有界冷却，不反复打服务", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = "busy";

    await invoke();
    const firstHealth = healthHits;
    const firstRetrieve = retrieveHits;
    expect(firstRetrieve).toBe(1);

    await invoke({ requestId: "req-abcdefghi" });
    // 冷却/失败缓存生效：不再新增健康或检索请求
    expect(healthHits).toBe(firstHealth);
    expect(retrieveHits).toBe(firstRetrieve);
  });

  it("9b. 取消：不调用生成模型，结算为真实零用量（0/0）", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    // 检索阶段慢响应：确保取消发生在生成模型之前
    kb.retrieve = "slow";

    const controller = new AbortController();
    const request = new Request("http://localhost/api/agent/chat", {
      method: "POST",
      headers: { authorization: "Bearer tok", "content-type": "application/json" },
      body: JSON.stringify({ message: "发布笔记最多几张图", requestId: "req-abcdefgh" }),
      signal: controller.signal,
    });
    mocks.collections.agent_messages = makeCollection();
    const pending = POST(request).then((response) => response.text());
    setTimeout(() => controller.abort(), 20);
    await pending.catch(() => "");

    // 取消后 provider 未被调用；结算以 0/0 上报
    expect(mocks.provider.generate).not.toHaveBeenCalled();
    const lastCall = (mocks.report.mock.calls as unknown as [string, string, { input: number; output: number }][]).at(-1);
    const settlement = lastCall?.[2];
    expect(settlement?.input).toBe(0);
    expect(settlement?.output).toBe(0);
  });

  it("9c. 健康失效：服务地址不可达时不阻断聊天，且给出无证据提示", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.health = "down";

    const { text } = await invoke();
    expect(text).toContain("最多 9 张"); // 正常生成
    expect(messagesText()).toContain("没有取得可引用的站内资料");
  });
});
