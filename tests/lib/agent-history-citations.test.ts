import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P2-E：历史接口返回引用元数据。
 * - 旧消息无 citations 字段 → []；
 * - 存储里的伪造 title/href 不采用，标题/链接由当前注册表重建；
 * - 已撤权/未知 sourceId 直接丢弃（历史引用不能绕过后续授权）。
 */

const mocks = vi.hoisted(() => ({
  collections: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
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
        sourceType: "user_help",
      },
    ]);
    expect(body.messages[0].citations[0]).not.toHaveProperty("indexVersion");
    expect(JSON.stringify(body)).not.toContain("evil.example");
    expect(JSON.stringify(body)).not.toContain("已撤权");
    expect(body.messages[1].citations).toEqual([]);
  });

  it("删除会话先逐条删消息再删会话（引用只随消息行删除，无孤儿表）", async () => {
    const response = await DELETE(
      new Request("http://localhost/api/agent/history?id=conv00000000001", { method: "DELETE" }),
    );
    expect(response.status).toBe(200);
    expect(mocks.collections.agent_messages.delete.mock.calls.map((call) => call[0])).toEqual(["m1", "m2"]);
    expect(mocks.collections.agent_conversations.delete).toHaveBeenCalledWith("conv00000000001");
  });
});
