import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProviderError } from "../../src/lib/agent/providers/types";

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
  bearerFrom: (req: Request) => {
    const raw = req.headers.get("authorization") ?? "";
    return raw.startsWith("Bearer ") ? raw.slice(7) : "tok";
  },
  verifyBearer: async (token: string) => ({
    kind: "ok",
    uid: token === "tok-b" ? "u_b_0000000001" : token === "tok-c" ? "u_c_0000000001" : "u_demo_0000001",
  }),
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
  retrieve?: Record<string, unknown> | "busy" | "empty" | "slow" | "delay";
};

const servers: Server[] = [];
let kbUrl = "";
let kb: KbBehaviour = {};
let healthHits = 0;
let retrieveHits = 0;
let lastQuery = "";

/** 检索 query = 可信问题本身，或在其后追加由确定性规则派生的事实关键词（不改变提问内容）。 */
function expectRetrievalQuery(source: string) {
  expect(lastQuery === source || lastQuery.startsWith(`${source} `)).toBe(true);
}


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
        if (kb.retrieve === "delay") {
          setTimeout(() => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(hitsPayload([hit()], "sufficient")));
          }, 300);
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

async function invoke(
  body: Record<string, unknown> = {},
  history: { role: string; content: string }[] = [],
  token = "tok",
) {
  mocks.collections.agent_messages = makeCollection(history);
  const response = await POST(
    new Request("http://localhost/api/agent/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: "发布笔记最多几张图，顺便说说拍摄技巧", requestId: "req-abcdefgh", ...body }),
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
  return { response, events, text, raw };
}

function messagesText(): string {
  return (mocks.provider.messages as { content: string }[]).map((m) => m.content).join("\n");
}

function messages(): { role: string; content: string }[] {
  return mocks.provider.messages as { role: string; content: string }[];
}

function createdRows(): Record<string, unknown>[] {
  return (mocks.collections.agent_messages.create.mock.calls as unknown as [Record<string, unknown>][]).map(
    (call) => call[0],
  );
}

function deletedIds(): string[] {
  return (mocks.collections.agent_messages.delete.mock.calls as unknown as [string][]).map((call) => call[0]);
}

function settlement() {
  return (mocks.report.mock.calls as unknown as [string, string, Record<string, unknown>][]).at(-1)?.[2] ?? {};
}

function citationsOf(events: { event: string; data: unknown }[]) {
  return events
    .filter((item) => item.event === "citations")
    .flatMap((item) => ((item.data as { citations?: unknown[] })?.citations ?? []) as Record<string, unknown>[]);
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
    expect(messages.some((message) => message.content === "发布笔记最多几张图，顺便说说拍摄技巧")).toBe(true);
  });

  it("3. regenerate：不丢失、不替换本轮问题；检索与生成用同一个问题", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    const question = "发布笔记最多几张图，顺便说说拍摄技巧";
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
    expectRetrievalQuery(question);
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

  it.each(["小乐，帮我把这句话翻译成法文", "能推荐几部电影吗", "炒饭怎么做"])(
    "明确越界问题不检索、不生成并正常结算：%s",
    async (message) => {
      process.env.LEMO_KNOWLEDGE_ENABLED = "true";
      process.env.LEMO_KNOWLEDGE_MODE = "answer";
      const { text, events } = await invoke({ message });
      expect(text).toContain("超出了我的服务范围");
      expect(healthHits + retrieveHits).toBe(0);
      expect(mocks.provider.generate).not.toHaveBeenCalled();
      expect(citationsOf(events)).toEqual([]);
      expect(settlement()).toMatchObject({ input: 0, output: 0, usageState: "complete", status: "done" });
    },
  );

  it("检索扩展保留原问，长问题不因追加词超过上限而跳过检索", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    const message = "聊天记录能恢复吗";
    await invoke({ message });
    expect(lastQuery).toBe(message + " 小乐 对话历史 删除 恢复");
    const long = message.padEnd(500, "啊");
    await invoke({ message: long, requestId: "req-longquery1" });
    expect(lastQuery).toBe(long);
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

  it("9b. 检索期间取消：未调用模型，结算为真实零用量（0/0、usageState=complete），并发槽释放", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    // 检索阶段慢响应：确保取消发生在生成模型之前
    kb.retrieve = "slow";

    const controller = new AbortController();
    const request = new Request("http://localhost/api/agent/chat", {
      method: "POST",
      headers: { authorization: "Bearer tok", "content-type": "application/json" },
      body: JSON.stringify({ message: "发布笔记最多几张图，顺便说说拍摄技巧", requestId: "req-abcdefgh" }),
      signal: controller.signal,
    });
    mocks.collections.agent_messages = makeCollection();
    const pending = POST(request).then((response) => response.text());
    setTimeout(() => controller.abort(), 20);
    await pending.catch(() => "");

    // 取消后 provider 未被调用；结算以 0/0 + complete 上报，且只结算一次
    expect(mocks.provider.generate).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledTimes(1);
    const settlement = (mocks.report.mock.calls as unknown as [string, string, {
      input: number;
      output: number;
      usageState: string;
    }][]).at(-1)?.[2];
    expect(settlement).toMatchObject({ input: 0, output: 0, usageState: "complete" });

    // 并发槽/inflight 必须释放；但 PB 的 requestId 幂等仍然有效，
    // 重新提问必须换新 requestId（同 requestId 会被 409 duplicate_request 拒绝）。
    kb.retrieve = hitsPayload([hit()], "sufficient");
    const next = await invoke({ requestId: "req-abcdefgh-2" });
    expect(next.response.status).toBe(200);
    expect(next.events.some((item) => item.event === "done")).toBe(true);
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

describe("S1 regenerate：可信历史问题", () => {
  function regenHistory() {
    return [
      { role: "user", content: "更早的问题" },
      { role: "assistant", content: "更早的回答" },
      { role: "user", content: "发布笔记最多几张图，顺便说说拍摄技巧" },
      { role: "assistant", content: "待替换的旧回答" },
    ];
  }

  it("客户端 message 与历史问题不一致：检索/生成都用历史问题，且只替换对应旧回答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");

    const { response, events } = await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "客户端伪造的问题" },
      regenHistory(),
    );

    expect(response.status).toBe(200);
    expectRetrievalQuery("发布笔记最多几张图，顺便说说拍摄技巧");
    const userTexts = messages().filter((message) => message.role === "user").map((message) => message.content);
    expect(userTexts.filter((text) => text === "发布笔记最多几张图，顺便说说拍摄技巧")).toHaveLength(1);
    expect(userTexts).not.toContain("客户端伪造的问题");
    // 只删被重新生成的那条回答（m3），更早问题的回答（m1）不能动
    expect(deletedIds()).toEqual(["m3"]);
    // 不重复写 user 消息
    expect(createdRows().some((row) => row.role === "user")).toBe(false);
    expect(events.some((item) => item.event === "done")).toBe(true);
  });

  it("会话尾部是尚未回答的问题：旧回答不替换，问题仍作为本轮问题", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");

    await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "更早的问题" },
      [
        { role: "user", content: "更早的问题" },
        { role: "assistant", content: "更早的回答" },
        { role: "user", content: "发布笔记最多几张图，顺便说说拍摄技巧" },
      ],
    );

    expectRetrievalQuery("发布笔记最多几张图，顺便说说拍摄技巧");
    expect(
      messages().filter((message) => message.role === "user" && message.content === "发布笔记最多几张图，顺便说说拍摄技巧"),
    ).toHaveLength(1);
    expect(deletedIds()).toEqual([]);
  });

  it("多次失败后同一问题后有多条 assistant：成功时服务端与前端同范围全部替换", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "重生成成功 [S1]。" },
      { kind: "finish" },
    ]);

    await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "发布笔记最多几张图，顺便说说拍摄技巧" },
      [
        { role: "user", content: "发布笔记最多几张图，顺便说说拍摄技巧" },
        { role: "assistant", content: "第一次失败回答" },
        { role: "assistant", content: "第二次失败回答" },
      ],
    );

    // m1/m2 都是本轮问题之后的旧 assistant；前端 replaceIds 也覆盖全部
    expect(deletedIds()).toEqual(["m1", "m2"]);
    const assistant = createdRows().find((row) => row.role === "assistant");
    expect(assistant?.content).toContain("重生成成功");
  });

  it("没有有效原始问题：明确失败、不生成、不删旧回答、按真实零用量结算", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";

    const { response, raw } = await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "客户端问题" },
      [{ role: "assistant", content: "旧回答" }],
    );

    expect(response.status).toBe(400);
    expect(JSON.parse(raw).code).toBe("regenerate_no_question");
    expect(mocks.provider.generate).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledTimes(1);
    expect(settlement()).toMatchObject({
      input: 0,
      output: 0,
      usageState: "complete",
      reason: "regenerate_no_question",
    });
    expect(createdRows()).toEqual([]);
    expect(deletedIds()).toEqual([]);
  });

  it("off 模式 regenerate 同样使用历史问题、不重复 user、不替换错回答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";

    await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "客户端伪造的问题" },
      regenHistory(),
    );

    expect(lastQuery).toBe("");
    const userTexts = messages().filter((message) => message.role === "user").map((message) => message.content);
    expect(userTexts.filter((text) => text === "发布笔记最多几张图，顺便说说拍摄技巧")).toHaveLength(1);
    expect(userTexts).not.toContain("客户端伪造的问题");
    expect(deletedIds()).toEqual(["m3"]);
  });

  it("预算紧张：原始问题仍保留且只出现一次，最终上下文 ≤ 8000 字符", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    const question = "发布笔记最多几张图，顺便说说拍摄技巧：" + "问".repeat(300);
    kb.retrieve = hitsPayload(
      Array.from({ length: 5 }, (_, index) => hit({ chunk_id: `c${index}`, excerpt: "证".repeat(240) })),
      "sufficient",
    );
    const history = [
      ...Array.from({ length: 10 }, (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        content: "历".repeat(1200),
      })),
      { role: "user", content: question },
      { role: "assistant", content: "待替换的旧回答" },
    ];

    await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "客户端伪造的问题" },
      history,
    );

    expectRetrievalQuery(question);
    const userTurns = messages().filter((message) => message.role === "user" && message.content === question);
    expect(userTurns).toHaveLength(1);
    const total = messages().reduce((sum, message) => sum + message.content.length, 0);
    expect(total).toBeLessThanOrEqual(8000);
  });
});

describe("S2 最终流式引用过滤", () => {
  it("styler 清洗后新形成的编号、长数字、嵌套、跨 chunk 都进不了最终文本", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "合法 [S1]，清洗后 [S(・ω・)9]，" },
      { kind: "text", text: "长编号 [S123" },
      { kind: "text", text: "4567]，嵌套 [[S8]]，" },
      { kind: "text", text: "跨块 [S" },
      { kind: "text", text: "7]" },
      { kind: "finish" },
    ]);

    const { text } = await invoke();

    expect(text).toContain("[S1]");
    expect(text).toContain("来源略");
    for (const bad of ["[S9]", "[S1234567]", "[S8]", "[S7]"]) {
      expect(text).not.toContain(bad);
    }
    const assistant = createdRows().find((row) => row.role === "assistant");
    expect(assistant?.content).toBe(text);
  });

  it("命中存在但全部未授权：最终注入为空，白名单为空，[S1] 也被替换", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit({ source_id: "docs/help/not-authorized.md" })], "sufficient");
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "看 [S1] 就知道了" },
      { kind: "finish" },
    ]);

    const { text } = await invoke();

    expect(text).not.toContain("[S1]");
    expect(text).toContain("来源略");
    expect(messagesText()).toContain("没有取得可引用的站内资料");
  });
});

describe("S3 Provider 启动状态与真实零用量", () => {
  it("已启动 provider 但未获得 usage：保持 unknown，不伪装成零消耗", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "没有用量事件" },
      { kind: "finish" },
    ]);

    const { events } = await invoke();

    expect(events.some((item) => item.event === "done")).toBe(true);
    expect(settlement()).toMatchObject({ input: 0, output: 0, usageState: "unknown" });
  });

  it("T3 只有 DONE、无正文也无工具调用 → 判为空回答失败，不假装完成", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.provider.generate.mockImplementation(() => [{ kind: "finish" }]);

    const { events, text } = await invoke();

    expect(text.trim()).toBe("");
    expect(events.some((item) => item.event === "error")).toBe(true);
    expect(events.some((item) => item.event === "done")).toBe(false);
    expect(settlement()).toMatchObject({ usageState: "unknown" });
  });

  it("T3 纯工具调用仍保留：无正文但有工具结果时不判空回答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.provider.generate.mockImplementation(() => [
      { kind: "tool", id: "c1", name: "calculate_scale", args: JSON.stringify({ modelHeightMm: 18000, scaleDenominator: 144 }) },
      { kind: "finish" },
    ]);

    const { events } = await invoke();

    expect(events.some((item) => item.event === "tool_start")).toBe(true);
    expect(events.some((item) => item.event === "tool_result")).toBe(true);
    expect(events.some((item) => item.event === "done")).toBe(true);
  });

  it("B 正常单字回答不被误判为空", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    /* 单字会被 styler 暂存在缓冲区，必须在判断前算作有效正文。 */
    mocks.provider.generate.mockImplementation(() => [{ kind: "text", text: "好" }, { kind: "finish" }]);

    const { events, text } = await invoke();

    expect(events.some((item) => item.event === "error")).toBe(false);
    expect(events.some((item) => item.event === "done")).toBe(true);
    expect(text).toContain("好");
  });

  it("B 自动颜文字不算有效正文：无正文仍判空回答", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.provider.generate.mockImplementation(() => [{ kind: "finish" }]);

    const { events } = await invoke();

    expect(events.some((item) => item.event === "error")).toBe(true);
    expect(events.some((item) => item.event === "done")).toBe(false);
    expect(settlement()).toMatchObject({ usageState: "unknown" });
  });

  it("A 首轮直接抛出带 timing 的 ProviderError：一次调用只记录一条 timing", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    const timing = {
      stage: "text_timeout" as const,
      httpStatus: 504,
      requestStartedAt: "2026-12-11T02:00:00.000Z",
      headersMs: 10,
      firstSseDataMs: 20,
      firstTextMs: null,
      endedMs: 40,
      doneMs: null,
      aborted: true,
      errorKind: "timeout" as const,
    };
    mocks.provider.generate.mockImplementation(function* () {
      throw new ProviderError("模型响应超时或已取消", 504, { timing });
    });

    const { events } = await invoke();

    expect(events.some((item) => item.event === "error")).toBe(true);
    const metrics = settlement().knowledgeMetrics as Record<string, unknown>;
    const timings = (metrics?.providerTimings ?? []) as { stage: string }[];
    expect(timings).toHaveLength(1);
    expect(timings[0]?.stage).toBe("text_timeout");
  });

  it("拿到 usage 后失败：保留已产生的 token，usageState=partial", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.provider.generate.mockImplementation(function* () {
      yield { kind: "text", text: "先出一段" };
      yield { kind: "usage", input: 11, output: 4 };
      throw new Error("provider failed");
    });

    const { events } = await invoke();

    expect(events.some((item) => item.event === "error")).toBe(true);
    expect(settlement()).toMatchObject({ input: 11, output: 4, usageState: "partial" });
  });

  it("检索期间 Agent 总超时：未启动 provider，结算 complete 0/0 且只结算一次", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = "slow";

    const timeoutController = new AbortController();
    const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) =>
      ms >= 5_000 ? timeoutController.signal : originalTimeout(ms),
    );
    try {
      setTimeout(() => timeoutController.abort(), 30);
      await invoke({ requestId: "req-timeout-001" });

      expect(mocks.provider.generate).not.toHaveBeenCalled();
      expect(mocks.report).toHaveBeenCalledTimes(1);
      expect(settlement()).toMatchObject({ input: 0, output: 0, usageState: "complete" });
    } finally {
      spy.mockRestore();
    }
  });

  it("regenerate 生成失败：旧回答保留（不删除），失败回答单独落库", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.provider.generate.mockImplementation(function* () {
      throw new Error("provider failed before usage");
    });

    const { events } = await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "发布笔记最多几张图，顺便说说拍摄技巧" },
      [
        { role: "user", content: "发布笔记最多几张图，顺便说说拍摄技巧" },
        { role: "assistant", content: "旧回答必须保留" },
      ],
    );

    expect(events.some((item) => item.event === "error")).toBe(true);
    expect(deletedIds()).toEqual([]);
    expect(settlement()).toMatchObject({ usageState: "unknown" });
    const assistant = createdRows().find((row) => row.role === "assistant");
    expect(assistant?.status).toBe("error");
  });
});

describe("附带局部修正：answer 数据限制与最终证据", () => {
  it("纯计算短路仍保留 answer 数据访问限制与无证据提示，且零知识请求", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    healthHits = 0;
    retrieveHits = 0;

    const { events } = await invoke({ message: "1/144 的 18 米换算成毫米是多少" });

    expect(healthHits).toBe(0);
    expect(retrieveHits).toBe(0);
    expect(messagesText()).toContain("没有权限获取用户的私人数据");
    expect(messagesText()).toContain("拿不到这些数据");
    expect(messagesText()).toContain("没有取得可引用的站内资料");
    const status = events.find((item) => item.event === "knowledge_status");
    expect(status?.data).toMatchObject({ outcome: "pure_calculation" });
  });

  it("计算 + 站内规则的混合问题不短路，正常检索并注入证据", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");

    // 没有分句标点/连接词，靠"两个疑问点"识别为混合问题（不扩充站内词表）
    await invoke({ message: "1/144 的 18 米有多长 发布笔记最多几张图怎么拍摄" });

    expect(retrieveHits).toBe(1);
    expect(lastQuery).toContain("发布笔记");
    expect(messagesText()).toContain("[S1]");
    expect(messagesText()).toContain("单帖最多 9 张图");
  });
});

describe("P2-E 请求幂等与引用事件", () => {
  it("原 requestId 重复提交仍 409；新 requestId 正常提问", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    mocks.consume.mockResolvedValueOnce({ kind: "ok", remaining: 19, duplicate: true });

    const duplicate = await invoke({ requestId: "req-duplicate-01" });
    expect(duplicate.response.status).toBe(409);
    expect(duplicate.events).toEqual([]);

    const fresh = await invoke({ requestId: "req-duplicate-02" });
    expect(fresh.response.status).toBe(200);
    expect(fresh.events.some((item) => item.event === "done")).toBe(true);
  });

  it("regenerate 成功：只落本轮引用，旧回答行被替换", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload(
      [hit({ source_id: "docs/help/tools.md", section: "工具箱", excerpt: "工具箱在底部。" })],
      "sufficient",
    );
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "新回答 [S1]。" },
      { kind: "finish" },
    ]);

    const { events } = await invoke(
      { regenerate: true, conversationId: "conv00000000001", message: "发布笔记最多几张图，顺便说说拍摄技巧" },
      [
        { role: "user", content: "发布笔记最多几张图，顺便说说拍摄技巧" },
        { role: "assistant", content: "旧回答 [S1]。" },
      ],
    );

    expect(deletedIds()).toEqual(["m1"]);
    const citations = citationsOf(events);
    expect(citations).toHaveLength(1);
    expect(citations[0]).toMatchObject({ title: "工具箱", sourceId: "docs/help/tools.md" });
    const assistant = createdRows().find((row) => row.role === "assistant");
    expect(assistant?.citations).toEqual(citations.map((c) => ({ ...c, indexVersion: INDEX_VERSION })));
  });
});

describe("P2-F1 知识运行指标", () => {
  it("answer 请求把模式/检索/证据/并发写入结算指标", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "回答 [S1]" },
      { kind: "finish" },
    ]);

    await invoke();
    const metrics = settlement().knowledgeMetrics as Record<string, unknown>;
    expect(metrics.mode).toBe("answer");
    expect(metrics.retrievalState).toBe("started");
    expect(metrics.retrieved).toBe(true);
    expect(metrics.evidence).toMatchObject({
      candidates: { items: 1 },
      injected: { items: 1 },
    });
    expect((metrics.evidence as { injected: { chars: number } }).injected.chars).toBeGreaterThan(0);
    expect((metrics.evidence as { injected: { tokens: number } }).injected.tokens).toBeGreaterThan(0);
    expect(metrics.concurrency).toMatchObject({ limit: 2, scope: "process_since_start" });
    expect(metrics.citations).toMatchObject({
      injected: 1,
      raw: 1,
      styled: 1,
      legal: 1,
      invalid: 0,
      emittedSources: 1,
      eventSent: true,
    });
    expect(metrics.timings).toHaveProperty("knowledgeTurnMs");
    expect(metrics.timings).toHaveProperty("totalMs");
    expect(JSON.stringify(metrics)).not.toContain("发布笔记最多几张图，顺便说说拍摄技巧");
  });

  it("shadow 也落可审计指标，off 记录 skipped/零检索", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "shadow";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    await invoke();
    const shadow = settlement().knowledgeMetrics as Record<string, unknown>;
    expect(shadow.mode).toBe("shadow");
    expect(shadow.retrieved).toBe(true);
    expect(shadow.evidence).toMatchObject({
      candidates: { items: 1 },
      injected: { items: 0 },
    });

    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    await invoke();
    const off = settlement().knowledgeMetrics as Record<string, unknown>;
    expect(off).toMatchObject({ mode: "off", retrievalState: "skipped", skipped: true, skipReason: "disabled", retrieved: false });
    expect(off.evidence).toMatchObject({
      candidates: { items: 0, chars: 0, tokens: 0 },
      injected: { items: 0, chars: 0, tokens: 0 },
    });
  });
});

describe("P2-F4 并发槽与故障边界", () => {
  function chatRequest(requestId: string, token: string) {
    return POST(
      new Request("http://localhost/api/agent/chat", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ message: "发布笔记最多几张图，顺便说说拍摄技巧", requestId }),
      }),
    );
  }

  it("全局 2 / 单人 1：超限返回 429，释放后可继续", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = "delay";
    mocks.collections.agent_messages = makeCollection();
    mocks.provider.generate.mockImplementation(() => [{ kind: "text", text: "并发回答" }, { kind: "finish" }]);

    const first = await chatRequest("req-concurrent-01", "tok");
    const second = await chatRequest("req-concurrent-02", "tok-b");
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    const third = await chatRequest("req-concurrent-03", "tok-c");
    expect(third.status).toBe(429);

    await Promise.all([first.text(), second.text()]);

    const after = await chatRequest("req-concurrent-04", "tok-c");
    expect(after.status).toBe(200);
    await after.text();

    /* 同一用户并发：第二个必须 429，释放后可再问 */
    const same1 = await chatRequest("req-concurrent-05", "tok");
    const same2 = await chatRequest("req-concurrent-06", "tok");
    const statuses = [same1.status, same2.status].sort();
    expect(statuses).toEqual([200, 429]);
    const ok = same1.status === 200 ? same1 : same2;
    await ok.text();
    const afterSame = await chatRequest("req-concurrent-07", "tok");
    expect(afterSame.status).toBe(200);
    await afterSame.text();
  });

  it("高频取消不泄漏并发槽", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = "delay";
    mocks.collections.agent_messages = makeCollection();
    mocks.provider.generate.mockImplementation(() => [{ kind: "text", text: "取消后恢复" }, { kind: "finish" }]);

    for (let i = 0; i < 3; i += 1) {
      const controller = new AbortController();
      const responsePromise = POST(
        new Request("http://localhost/api/agent/chat", {
          method: "POST",
          headers: { authorization: "Bearer tok", "content-type": "application/json" },
          body: JSON.stringify({ message: "发布笔记最多几张图，顺便说说拍摄技巧", requestId: `req-cancel-${i}` }),
          signal: controller.signal,
        }),
      ).then((response) => response.text());
      setTimeout(() => controller.abort(), 10);
      await responsePromise.catch(() => "");
    }

    const after = await invoke({ requestId: "req-cancel-after" });
    expect(after.response.status).toBe(200);
    expect(after.events.some((event) => event.event === "done")).toBe(true);
  });

  it("知识服务 503 → 降级生成；重置健康缓存后恢复检索", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = "busy";
    const down = await invoke({ requestId: "req-fault-01" });
    expect(down.response.status).toBe(200);
    expect(down.text).toContain("最多 9 张");

    /* 失败缓存 5s 冷却：换 requestId 仍不重复打服务，但聊天正常 */
    const cached = await invoke({ requestId: "req-fault-02" });
    expect(cached.response.status).toBe(200);
    expect(retrieveHits).toBe(1);

    /* 恢复：清空健康注册表（模拟冷却到期/服务恢复）后可再次检索 */
    resetHealthRegistry();
    kb.retrieve = hitsPayload([hit()], "sufficient");
    const recovered = await invoke({ requestId: "req-fault-03" });
    expect(recovered.response.status).toBe(200);
    expect(retrieveHits).toBe(2);
  });
});

describe("P2-E SSE citations 协议", () => {
  it("只发送正文实际使用且合法的来源；标题/链接来自服务端注册表", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload(
      [
        hit({ chunk_id: "a", section: "图片数量", excerpt: "单帖最多 9 张图。" }),
        hit({
          chunk_id: "b",
          source_id: "docs/help/tools.md",
          section: "工具箱入口",
          excerpt: "工具箱在底部导航。",
          source_url: "https://evil.example/x",
        }),
      ],
      "sufficient",
    );
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "看图 [S2]，再看 [S1]，虚构 [S9]。" },
      { kind: "finish" },
    ]);

    const { text, events } = await invoke();
    const citations = citationsOf(events);
    expect(citations.map((item) => item.marker)).toEqual(["S1", "S2"]);
    expect(citations[0]).toMatchObject({
      title: "发布笔记",
      section: "图片数量",
      href: "/help",
      sourceId: "docs/help/publish-note.md",
    });
    expect(citations[0]).not.toHaveProperty("indexVersion");
    expect(citations[1]).toMatchObject({ title: "工具箱", href: "/help", sourceId: "docs/help/tools.md" });
    expect(JSON.stringify(citations)).not.toContain("evil.example");
    expect(text).toContain("[S1]");
    expect(text).toContain("[S2]");
    expect(text).not.toContain("[S9]");

    const citationEventAt = events.findIndex((item) => item.event === "citations");
    const doneAt = events.findIndex((item) => item.event === "done");
    expect(citationEventAt).toBeGreaterThan(-1);
    expect(citationEventAt).toBeLessThan(doneAt);

    const assistant = createdRows().find((row) => row.role === "assistant");
    expect(assistant?.citations).toEqual(citations.map((c) => ({ ...c, indexVersion: INDEX_VERSION })));
  });

  it("未使用的证据不冒充来源；无引用时事件为空", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload(
      [
        hit({ chunk_id: "a" }),
        hit({ chunk_id: "b", source_id: "docs/help/tools.md", section: "工具箱", excerpt: "工具箱在底部。" }),
      ],
      "sufficient",
    );
    mocks.provider.generate.mockImplementation(() => [
      { kind: "text", text: "只用了 [S1]。" },
      { kind: "finish" },
    ]);

    const { events } = await invoke();
    expect(citationsOf(events).map((item) => item.marker)).toEqual(["S1"]);

    mocks.provider.generate.mockImplementation(() => [{ kind: "text", text: "没有引用。" }, { kind: "finish" }]);
    const second = await invoke();
    expect(citationsOf(second.events)).toEqual([]);
    expect(second.events.some((item) => item.event === "citations")).toBe(false);
  });

  it("off/shadow 即使正文有 [S1] 也不发送 citations 事件", async () => {
    mocks.provider.generate.mockImplementation(() => [{ kind: "text", text: "看 [S1]。" }, { kind: "finish" }]);

    process.env.LEMO_KNOWLEDGE_ENABLED = "false";
    process.env.LEMO_KNOWLEDGE_MODE = "off";
    const off = await invoke();
    expect(off.events.some((item) => item.event === "citations")).toBe(false);

    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "shadow";
    kb.retrieve = hitsPayload([hit()], "sufficient");
    const shadow = await invoke();
    expect(shadow.events.some((item) => item.event === "citations")).toBe(false);
    expect(shadow.text).toContain("[S1]"); // shadow 不注入、不清洗
  });

  it("中断时 citations 只包含已推送正文里的合法编号，和落库一致", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    kb.retrieve = hitsPayload(
      [
        hit({ chunk_id: "a" }),
        hit({ chunk_id: "b", source_id: "docs/help/tools.md", section: "工具箱", excerpt: "工具箱在底部。" }),
      ],
      "sufficient",
    );
    mocks.provider.generate.mockImplementation(function* () {
      yield { kind: "text", text: "先说 [S2]" };
      throw new Error("provider failed");
    });

    const { text, events } = await invoke();
    expect(text).toContain("[S2]");
    const citations = citationsOf(events);
    expect(citations.map((item) => item.marker)).toEqual(["S2"]);
    const assistant = createdRows().find((row) => row.role === "assistant");
    expect(assistant?.citations).toEqual(citations.map((c) => ({ ...c, indexVersion: INDEX_VERSION })));
  });

  it("同编号跨轮不串源：每轮 citations/落库各自独立", async () => {
    process.env.LEMO_KNOWLEDGE_ENABLED = "true";
    process.env.LEMO_KNOWLEDGE_MODE = "answer";
    mocks.provider.generate.mockImplementation(() => [{ kind: "text", text: "看 [S1]。" }, { kind: "finish" }]);

    kb.retrieve = hitsPayload([hit()], "sufficient");
    const first = await invoke({ requestId: "req-p2e-first" });
    const firstAssistant = createdRows().find((row) => row.role === "assistant");
    const firstCitations = citationsOf(first.events);
    expect(firstCitations[0]?.title).toBe("发布笔记");

    kb.retrieve = hitsPayload(
      [hit({ source_id: "docs/help/tools.md", section: "工具箱", excerpt: "工具箱在底部。" })],
      "sufficient",
    );
    const second = await invoke({ requestId: "req-p2e-second" });
    const secondAssistant = createdRows().find((row) => row.role === "assistant");
    const secondCitations = citationsOf(second.events);
    expect(secondCitations[0]?.title).toBe("工具箱");
    expect(firstCitations[0]?.sourceId).toBe("docs/help/publish-note.md");
    expect(secondCitations[0]?.sourceId).toBe("docs/help/tools.md");
    expect(firstAssistant?.citations).toEqual(firstCitations.map((c) => ({ ...c, indexVersion: INDEX_VERSION })));
    expect(secondAssistant?.citations).toEqual(secondCitations.map((c) => ({ ...c, indexVersion: INDEX_VERSION })));
  });
});
