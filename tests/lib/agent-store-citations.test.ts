// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CitationSource } from "../../src/lib/knowledge/citation-types";

/**
 * P2-E：引用状态按单条 assistant 消息隔离。
 * 同编号 S1 在两轮里必须各自指向当轮来源；重新生成清掉旧回答的 citations。
 */

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  queue: [] as string[],
  mood: vi.fn(),
}));

vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: { isValid: true, token: "tok" } }),
}));
vi.mock("@/features/mascot/mascotStore", () => ({
  mascotReact: vi.fn(),
  useMascotStore: {
    getState: () => ({ mood: "idle", setMood: mocks.mood }),
  },
}));
vi.mock("../../src/features/agent/entry", () => ({ readEntryContext: () => undefined }));

const { useAgentStore } = await import("../../src/features/agent/agentStore");

function citation(title: string, sourceId: string): CitationSource {
  return {
    marker: "S1",
    title,
    section: "章节",
    excerpt: `${title}摘录`,
    href: "/help",
    sourceId,
    indexVersion: "idx2.test",
  };
}

function sse(text: string, citations: CitationSource[]): string {
  return [
    `event: start\ndata: ${JSON.stringify({ conversationId: "conv00000000001", remaining: 9 })}\n\n`,
    `event: text_delta\ndata: ${JSON.stringify({ text })}\n\n`,
    `event: citations\ndata: ${JSON.stringify({ citations })}\n\n`,
    `event: done\ndata: ${JSON.stringify({ conversationId: "conv00000000001", messageId: "m1" })}\n\n`,
  ].join("");
}

function responseFor(url: string): unknown {
  if (url !== "/api/agent/chat") {
    return { ok: true, json: async () => ({ ok: true, conversations: [] }) };
  }
  const body = mocks.queue.shift() ?? "";
  const encoder = new TextEncoder();
  let sent = false;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          if (sent) return { done: true, value: undefined };
          sent = true;
          return { done: false, value: encoder.encode(body) };
        },
      }),
    },
  };
}

beforeEach(() => {
  mocks.queue.length = 0;
  mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async (url: string) => responseFor(url));
  vi.stubGlobal("fetch", mocks.fetch);
  useAgentStore.setState({
    messages: [],
    streaming: false,
    conversationId: null,
    error: null,
    conversations: [],
  });
});

describe("P2-E 引用按 assistant 消息隔离", () => {
  it("两轮都出现 S1 时各自保留当轮来源", async () => {
    mocks.queue.push(sse("第一轮 [S1]", [citation("发布笔记", "docs/help/publish-note.md")]));
    await useAgentStore.getState().send("第一问");
    expect(useAgentStore.getState().messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(useAgentStore.getState().messages[1].citations[0].title).toBe("发布笔记");

    mocks.queue.push(sse("第二轮 [S1]", [citation("工具箱", "docs/help/tools.md")]));
    await useAgentStore.getState().send("第二问");
    const messages = useAgentStore.getState().messages;
    expect(messages).toHaveLength(4);
    expect(messages[1].citations[0].sourceId).toBe("docs/help/publish-note.md");
    expect(messages[3].citations[0].sourceId).toBe("docs/help/tools.md");
  });

  it("重新生成不继承旧回答的 citations", async () => {
    mocks.queue.push(sse("旧回答 [S1]", [citation("发布笔记", "docs/help/publish-note.md")]));
    await useAgentStore.getState().send("问题");
    expect(useAgentStore.getState().messages[1].citations).toHaveLength(1);

    mocks.queue.push(sse("新回答 [S1]", [citation("工具箱", "docs/help/tools.md")]));
    await useAgentStore.getState().regenerate();
    const messages = useAgentStore.getState().messages;
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1].citations).toHaveLength(1);
    expect(messages[1].citations[0].sourceId).toBe("docs/help/tools.md");
    expect(messages.some((m) => m.citations.some((c) => c.sourceId === "docs/help/publish-note.md"))).toBe(false);
  });

  it("旧服务端不发 citations 事件：正文正常，citations 为空", async () => {
    const encoder = new TextEncoder();
    let sent = false;
    mocks.fetch.mockImplementation(async () => ({
      ok: true,
      body: {
        getReader: () => ({
          read: async () => {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return {
              done: false,
              value: encoder.encode(`event: text_delta\ndata: ${JSON.stringify({ text: "旧协议 [S1]" })}\n\nevent: done\ndata: {}\n\n`),
            };
          },
        }),
      },
    }));
    await useAgentStore.getState().send("旧客户端");
    const messages = useAgentStore.getState().messages;
    expect(messages[1].content).toContain("[S1]");
    expect(messages[1].citations).toEqual([]);
  });
});
