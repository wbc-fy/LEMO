import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * chat 路由级幂等（P1 复审）：
 *   - 重复 requestId：不扣额度、**不跑模型**、不建消息/会话、不涨亲密度，明确返回 409；
 *   - 扣额度后、进流前的失败路径必须有结算状态（不能停在 reserved）；
 *   - 正常回合结算带 usageKnown（区分未知用量与真实零消耗）。
 */
const mocks = vi.hoisted(() => ({
  consume: vi.fn(),
  report: vi.fn(async () => true),
  run: vi.fn(),
  collections: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
}));

vi.mock("@/lib/agent/auth", () => ({
  pbBase: () => "http://pb.local",
  bearerFrom: () => "tok",
  verifyBearer: async () => ({ kind: "ok", uid: "u_demo_0000001" }),
}));

vi.mock("@/lib/agent/quota", () => ({
  consumeQuota: mocks.consume,
  reportUsage: mocks.report,
}));

vi.mock("@/lib/agent/orchestrator", () => ({ runAgent: mocks.run }));
vi.mock("../../services/ai/providers/zhipu", () => ({ zhipuProvider: {} }));
vi.mock("../../services/ai/providers/types", () => ({
  ProviderError: class ProviderError extends Error {},
}));
vi.mock("../../services/ai/style", () => ({
  createReplyStyler: () => ({ push: (t: string) => t, pending: () => "", finish: () => "" }),
  stripEmoji: (s: string) => s,
}));
vi.mock("@/lib/agent/level", () => ({ expGain: () => 5 }));
vi.mock("../../services/ai/context", () => ({
  buildContextMessages: () => [],
}));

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
    body: JSON.stringify({ message: "你好", requestId: "req-abcdefgh", ...body }),
  });
}

beforeEach(() => {
  process.env.LEMO_AGENT_ENABLED = "true";
  process.env.LEMO_AI_API_KEY = "test-key";
  mocks.collections.agent_conversations = makeCollection();
  mocks.collections.agent_messages = makeCollection();
  mocks.collections.agent_preferences = makeCollection();
  mocks.consume.mockReset();
  mocks.report.mockReset().mockResolvedValue(true);
  mocks.run.mockReset();
});

describe("chat 路由幂等", () => {
  it("重复 requestId → 409 duplicate_request，且不跑模型、不写消息、不涨亲密度", async () => {
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 5, duplicate: true });

    const res = await POST(request());
    const body = (await res.json()) as { code?: string };

    expect(res.status).toBe(409);
    expect(body.code).toBe("duplicate_request");
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.collections.agent_messages.create).not.toHaveBeenCalled();
    expect(mocks.collections.agent_conversations.create).not.toHaveBeenCalled();
    expect(mocks.collections.agent_preferences.create).not.toHaveBeenCalled();
    expect(mocks.collections.agent_preferences.update).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled(); // 重复请求不重复结算
  });

  it("扣额度后建会话失败 → 显式结算(conversation_create_failed)且不跑模型", async () => {
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19, duplicate: false });
    mocks.collections.agent_conversations.create.mockRejectedValueOnce(new Error("db down"));

    const res = await POST(request());
    expect(res.status).toBe(503);
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ status: "error", reason: "conversation_create_failed", usageState: "complete" }),
    );
  });

  it("扣额度后读历史失败 → 显式结算(history_read_failed)", async () => {
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19, duplicate: false });
    mocks.collections.agent_messages.getFullList.mockRejectedValueOnce(new Error("db down"));

    const res = await POST(request());
    expect(res.status).toBe(503);
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ reason: "history_read_failed" }),
    );
  });

  it("扣额度后 user 消息落库失败 → 显式结算(user_message_persist_failed)", async () => {
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 19, duplicate: false });
    mocks.collections.agent_messages.create.mockRejectedValueOnce(new Error("db down"));

    const res = await POST(request());
    expect(res.status).toBe(503);
    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ reason: "user_message_persist_failed" }),
    );
  });

  it("正常回合：结算带 usageKnown 与实际 token，亲密度只加一次", async () => {
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 18, duplicate: false });
    mocks.collections.agent_preferences.getFirstListItem.mockRejectedValueOnce(new Error("no pref"));
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "你好呀" };
      yield { type: "usage", input: 10, output: 5, state: "complete" };
      yield { type: "done" };
    });

    const res = await POST(request());
    expect(res.status).toBe(200);
    await res.text(); // 排空 SSE，确保 finally 结算完成

    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ input: 10, output: 5, status: "done", usageState: "complete" }),
    );
    expect(mocks.collections.agent_preferences.create).toHaveBeenCalledTimes(1);
  });

  it("模型异常且未收到 usage → 结算标记 usageKnown=false（未知用量≠零消耗）", async () => {
    mocks.consume.mockResolvedValue({ kind: "ok", remaining: 18, duplicate: false });
    mocks.run.mockImplementation(async function* () {
      yield { type: "text_delta", text: "半句" };
      throw new Error("provider exploded");
    });

    const res = await POST(request());
    await res.text();

    expect(mocks.report).toHaveBeenCalledWith(
      "tok",
      "req-abcdefgh",
      expect.objectContaining({ status: "error", usageState: "unknown" }),
    );
  });
});
