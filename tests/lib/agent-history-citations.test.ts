import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P2-E：历史接口返回引用元数据。
 * - 旧消息无 citations 字段 → []；
 * - 存储里的伪造 title/href 不采用，标题/链接由当前注册表重建；
 * - 已撤权/未知 sourceId 直接丢弃（历史引用不能绕过后续授权）。
 */

const mocks = vi.hoisted(() => ({
  collections: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
  send: vi.fn(),
}));

vi.mock("@/lib/agent/auth", () => ({
  pbBase: () => "http://pb.local",
  bearerFrom: () => "tok",
  verifyBearer: async () => ({ kind: "ok", uid: "u1" }),
}));
vi.mock("@/lib/server/rateLimit", () => ({ rateLimitResponse: () => null }));
vi.mock("pocketbase", () => ({
  default: class MockPocketBase {
    authStore = { save: vi.fn() };
    send = mocks.send;
    filter(template: string) {
      return template;
    }
    collection(name: string) {
      return mocks.collections[name];
    }
  },
}));

const { GET, DELETE } = await import("../../src/app/api/agent/history/route");

beforeEach(() => {
  mocks.send.mockReset().mockResolvedValue({ ok: true });
  mocks.collections.agent_messages = {
    getFullList: vi.fn(async () => [
      {
        id: "m1",
        role: "assistant",
        content: "答案 [S1]",
        status: "done",
        toolResults: [],
        citations: [
          {
            marker: "S1",
            title: "伪造标题",
            section: "图片数量",
            excerpt: "单帖最多 9 张图。",
            href: "https://evil.example/x",
            sourceId: "docs/help/publish-note.md",
            indexVersion: "idx2.test",
          },
          {
            marker: "S2",
            title: "已撤权",
            section: "旧章节",
            excerpt: "旧摘录",
            href: "/help",
            sourceId: "docs/help/revoked.md",
            indexVersion: "idx2.test",
          },
        ],
      },
      { id: "m2", role: "assistant", content: "旧消息", status: "done", toolResults: [] },
    ]),
    delete: vi.fn(async () => true),
  };
  mocks.collections.agent_conversations = { getFullList: vi.fn(async () => []), delete: vi.fn(async () => true) };
});

describe("P2-E 历史引用读取", () => {
  it("重建可信标题/链接、丢弃撤权来源、旧消息回落 []", async () => {
    const response = await GET(new Request("http://localhost/api/agent/history?id=conv00000000001"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      messages: { id: string; citations: { marker: string; title: string; href: string; sourceId: string }[] }[];
    };
    expect(body.messages[0].citations).toEqual([
      {
        marker: "S1",
        title: "发布笔记",
        section: "图片数量",
        excerpt: "单帖最多 9 张图。",
        href: "/help",
        sourceId: "docs/help/publish-note.md",
      },
    ]);
    expect(body.messages[0].citations[0]).not.toHaveProperty("indexVersion");
    expect(JSON.stringify(body)).not.toContain("evil.example");
    expect(JSON.stringify(body)).not.toContain("已撤权");
    expect(body.messages[1].citations).toEqual([]);
  });

  const remove = (cid = "conv00000000001") =>
    DELETE(new Request("http://localhost/api/agent/history?id=" + cid, { method: "DELETE" }));

  it("只调用一次事务接口，不再下载和逐条删除历史消息", async () => {
    const response = await remove();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith("/api/lemo/agent/history/delete", expect.objectContaining({
      method: "POST", body: { conversationId: "conv00000000001" },
    }));
    expect(mocks.collections.agent_messages.getFullList).not.toHaveBeenCalled();
    expect(mocks.collections.agent_messages.delete).not.toHaveBeenCalled();
    expect(mocks.collections.agent_conversations.delete).not.toHaveBeenCalled();
  });

  it("拒绝无效编号，区分会话缺失、未升级和事务失败，失败也不回落逐条删除", async () => {
    expect((await remove("bad")).status).toBe(400);
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.send.mockRejectedValueOnce({ status: 404, response: { code: "conversation_missing" } });
    expect((await remove()).status).toBe(404);
    for (const status of [401, 403, 404, 500, 503, 0]) {
      mocks.send.mockRejectedValueOnce({ status });
      expect((await remove()).status).toBe(status === 401 || status === 403 ? status : 503);
    }
    mocks.send.mockResolvedValueOnce({ ok: false });
    expect((await remove()).status).toBe(503);
    expect(mocks.collections.agent_messages.delete).not.toHaveBeenCalled();
    expect(mocks.collections.agent_conversations.delete).not.toHaveBeenCalled();
  });
});
