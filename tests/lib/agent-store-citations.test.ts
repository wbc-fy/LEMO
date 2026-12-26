// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CitationSource } from "../../src/lib/knowledge/citation-types";

/**
 * P2-E / R3：引用按 assistant 消息隔离，重新生成可恢复，历史请求防过期覆盖。
 */

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  chat: [] as unknown[],
  history: new Map<string, unknown>(),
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
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type MockResponse = {
  ok: boolean;
  body?: { getReader: () => { read: () => Promise<{ done: boolean; value?: Uint8Array }> } };
  json: () => Promise<unknown>;
};

function sseResponse(body: string): MockResponse {
  const encoder = new TextEncoder();
  let sent = false;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          if (sent) return { done: true };
          sent = true;
          return { done: false, value: encoder.encode(body) };
        },
      }),
    },
    json: async () => ({}),
  };
}

function sse(text: string, citations: CitationSource[]): string {
  return [
    `event: start\ndata: ${JSON.stringify({ conversationId: "conv00000000001", remaining: 9 })}\n\n`,
    `event: text_delta\ndata: ${JSON.stringify({ text })}\n\n`,
    `event: citations\ndata: ${JSON.stringify({ citations })}\n\n`,
    `event: done\ndata: ${JSON.stringify({ conversationId: "conv00000000001", messageId: "msg000000000001" })}\n\n`,
  ].join("");
}

function deferredStream(prefix: string, hold: Promise<void>, signal?: AbortSignal): MockResponse {
  const encoder = new TextEncoder();
  let phase = 0;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          if (phase === 0) {
            phase = 1;
            return {
              done: false,
              value: encoder.encode(
                `event: start\ndata: {"conversationId":"conv00000000001","remaining":8}\n\n` +
                  `event: text_delta\ndata: ${JSON.stringify({ text: prefix })}\n\n`,
              ),
            };
          }
          if (phase === 1) {
            phase = 2;
            await hold;
            if (signal?.aborted) throw new DOMException("aborted", "AbortError");
          }
          if (phase === 2) {
            phase = 3;
            return {
              done: false,
              value: encoder.encode(
                `event: citations\ndata: ${JSON.stringify({ citations: [citation("工具箱", "docs/help/tools.md")] })}\n\n` +
                  `event: done\ndata: {"conversationId":"conv00000000001","messageId":"msg000000000002"}\n\n`,
              ),
            };
          }
          return { done: true };
        },
      }),
    },
    json: async () => ({}),
  };
}

function interruptedStream(prefix: string): MockResponse {
  const encoder = new TextEncoder();
  let sent = false;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          if (!sent) {
            sent = true;
            return {
              done: false,
              value: encoder.encode(
                `event: start\ndata: {"conversationId":"conv00000000001","remaining":8}\n\n` +
                  `event: text_delta\ndata: ${JSON.stringify({ text: prefix })}\n\n`,
              ),
            };
          }
          throw new Error("stream broke");
        },
      }),
    },
    json: async () => ({}),
  };
}

function waitingAbortStream(signal?: AbortSignal): MockResponse {
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          await new Promise<never>((_, reject) => {
            const fail = () => reject(new DOMException("aborted", "AbortError"));
            if (signal?.aborted) fail();
            else signal?.addEventListener("abort", fail, { once: true });
          });
          return { done: true };
        },
      }),
    },
    json: async () => ({}),
  };
}

function jsonResponse(body: unknown): MockResponse {
  return { ok: true, json: async () => body };
}

beforeEach(() => {
  mocks.chat.length = 0;
  mocks.history.clear();
  mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/agent/chat") {
      const next = mocks.chat.shift();
      if (!next) throw new Error("no chat response queued");
      return typeof next === "function" ? (next as (init: RequestInit | undefined) => unknown)(init) : next;
    }
    if (url.startsWith("/api/agent/history?id=")) {
      const id = new URL(`http://x${url}`).searchParams.get("id") ?? "";
      return mocks.history.get(id) ?? jsonResponse({ ok: true, messages: [] });
    }
    return jsonResponse({ ok: true, conversations: [] });
  });
  vi.stubGlobal("fetch", mocks.fetch);
  useAgentStore.setState({
    messages: [],
    streaming: false,
    conversationId: null,
    error: null,
    conversations: [],
  });
});

describe("删除历史会话", () => {
  const cid = "conv00000000001";
  const row = { id: cid, title: "测试会话", updated: "" };
  const message = { id: "m1", role: "user" as const, content: "原消息", status: "done" as const, tools: [], citations: [] };

  beforeEach(() => {
    useAgentStore.setState({ owner: "alice", conversationId: cid, messages: [message], conversations: [row] });
  });

  it("服务端未确认时保留当前会话和历史，重试成功才清理", async () => {
    const store = useAgentStore.getState();
    mocks.fetch.mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce(jsonResponse({ ok: false }))
      .mockRejectedValueOnce(Error("网络断开"));
    for (let i = 0; i < 3; i++) {
      await store.deleteConversation(cid);
      expect(useAgentStore.getState()).toMatchObject({
        conversationId: cid, messages: [message], conversations: [row], error: expect.stringContaining("未能确认删除"),
      });
    }
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    await store.deleteConversation(cid);
    expect(useAgentStore.getState()).toMatchObject({ conversationId: null, messages: [], conversations: [], error: null });
  });

  it("重复点按仅发一次删除，旧列表晚到不能恢复已删会话", async () => {
    const pending = deferred<MockResponse>();
    const old = deferred<MockResponse>();
    const store = useAgentStore.getState();
    mocks.fetch.mockReturnValueOnce(old.promise).mockReturnValueOnce(pending.promise);
    const refresh = store.refreshHistory();
    const remove = store.deleteConversation(cid);
    await store.deleteConversation(cid);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    pending.resolve(jsonResponse({ ok: true }));
    await remove;
    old.resolve(jsonResponse({ ok: true, conversations: [row] }));
    await refresh;
    expect(useAgentStore.getState().conversations).toEqual([]);
  });

  it("切号后的失败回执不影响新账号", async () => {
    const pending = deferred<MockResponse>();
    mocks.fetch.mockReturnValueOnce(pending.promise);
    const remove = useAgentStore.getState().deleteConversation(cid);
    useAgentStore.getState().syncOwner("bob");
    pending.reject(Error("超时"));
    await remove;
    expect(useAgentStore.getState()).toMatchObject({ owner: "bob", error: null, messages: [] });
  });
});

describe("P2-E 引用按 assistant 消息隔离", () => {
  it("两轮都出现 S1 时各自保留当轮来源", async () => {
    mocks.chat.push(sseResponse(sse("第一轮 [S1]", [citation("发布笔记", "docs/help/publish-note.md")])));
    await useAgentStore.getState().send("第一问");
    expect(useAgentStore.getState().messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(useAgentStore.getState().messages[1].citations[0].title).toBe("发布笔记");

    mocks.chat.push(sseResponse(sse("第二轮 [S1]", [citation("工具箱", "docs/help/tools.md")])));
    await useAgentStore.getState().send("第二问");
    const messages = useAgentStore.getState().messages;
    expect(messages).toHaveLength(4);
    expect(messages[1].citations[0].sourceId).toBe("docs/help/publish-note.md");
    expect(messages[3].citations[0].sourceId).toBe("docs/help/tools.md");
  });

  it("旧服务端不发 citations 事件：正文正常，citations 为空", async () => {
    mocks.chat.push(
      sseResponse(`event: text_delta\ndata: ${JSON.stringify({ text: "旧协议 [S1]" })}\n\nevent: done\ndata: {}\n\n`),
    );
    await useAgentStore.getState().send("旧客户端");
    const messages = useAgentStore.getState().messages;
    expect(messages[1].content).toContain("[S1]");
    expect(messages[1].citations).toEqual([]);
  });
});

describe("P2-E 重新生成状态一致性", () => {
  async function seedOldAnswer() {
    mocks.chat.push(sseResponse(sse("旧回答 [S1]", [citation("发布笔记", "docs/help/publish-note.md")])));
    await useAgentStore.getState().send("问题");
    const old = useAgentStore.getState().messages[1];
    expect(old.citations).toHaveLength(1);
    return old;
  }

  it("成功：旧回答保留到新回答完成，成功后只留新引用", async () => {
    const old = await seedOldAnswer();
    const hold = deferred();
    mocks.chat.push((init: RequestInit | undefined) => deferredStream("新回答 [S1]", hold.promise, init?.signal ?? undefined));

    const regenerating = useAgentStore.getState().regenerate();
    await Promise.resolve();
    const during = useAgentStore.getState().messages;
    expect(during).toHaveLength(3);
    expect(during[1].id).toBe(old.id);
    expect(during[1].citations[0].sourceId).toBe("docs/help/publish-note.md");
    expect(during[2].status).toBe("streaming");

    hold.resolve();
    await regenerating;
    const messages = useAgentStore.getState().messages;
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1].citations).toHaveLength(1);
    expect(messages[1].citations[0].sourceId).toBe("docs/help/tools.md");
    expect(messages.some((m) => m.id === old.id)).toBe(false);
  });

  it("HTTP 失败：恢复旧回答及引用，展示可重试错误", async () => {
    const old = await seedOldAnswer();
    mocks.chat.push({ ok: false, json: async () => ({ error: "额度服务暂不可用" }) });

    await useAgentStore.getState().regenerate();
    const state = useAgentStore.getState();
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1].id).toBe(old.id);
    expect(state.messages[1].citations[0].sourceId).toBe("docs/help/publish-note.md");
    expect(state.error).toContain("额度服务暂不可用");
  });

  it("SSE 中断：恢复旧回答，不留下半截新回答", async () => {
    const old = await seedOldAnswer();
    mocks.chat.push(interruptedStream("新回答半截"));

    await useAgentStore.getState().regenerate();
    const state = useAgentStore.getState();
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1].id).toBe(old.id);
    expect(state.messages[1].citations[0].sourceId).toBe("docs/help/publish-note.md");
    expect(state.error).toContain("已保留上一次回答");
  });

  it("用户取消：恢复旧回答并展示中断状态", async () => {
    const old = await seedOldAnswer();
    mocks.chat.push((init: RequestInit | undefined) => waitingAbortStream(init?.signal ?? undefined));

    const regenerating = useAgentStore.getState().regenerate();
    await Promise.resolve();
    expect(useAgentStore.getState().messages).toHaveLength(3);
    useAgentStore.getState().stop();
    await regenerating;

    const state = useAgentStore.getState();
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1].id).toBe(old.id);
    expect(state.error).toContain("已保留上一次回答");
    expect(state.streaming).toBe(false);
  });

  it("done 的 messageId 缺失/空白/非法：不替换旧回答", async () => {
    const old = await seedOldAnswer();
    const invalidIds: unknown[] = [undefined, "", "m1", "msg00000000000!", "msg0000000000012", 123];

    for (const value of invalidIds) {
      const data: Record<string, unknown> = { conversationId: "conv00000000001" };
      if (value !== undefined) data.messageId = value;
      mocks.chat.push(
        sseResponse(
          `event: text_delta\ndata: ${JSON.stringify({ text: "新回答 [S1]。" })}\n\n` +
            `event: done\ndata: ${JSON.stringify(data)}\n\n`,
        ),
      );
      await useAgentStore.getState().regenerate();
      const state = useAgentStore.getState();
      expect(state.messages, `messageId=${JSON.stringify(value)}`).toHaveLength(2);
      expect(state.messages[1].id).toBe(old.id);
      expect(state.messages[1].citations[0].sourceId).toBe("docs/help/publish-note.md");
      expect(state.error).toContain("已保留上一次回答");
    }
  });
});

describe("P2-E 历史加载世代", () => {
  it("两个历史请求乱序返回：后发起的请求胜出", async () => {
    const a = deferred<MockResponse>();
    const b = deferred<MockResponse>();
    mocks.history.set("aaaaaaaaaaaaaaa", a.promise);
    mocks.history.set("bbbbbbbbbbbbbbb", b.promise);

    const first = useAgentStore.getState().loadConversation("aaaaaaaaaaaaaaa");
    const second = useAgentStore.getState().loadConversation("bbbbbbbbbbbbbbb");
    b.resolve(jsonResponse({ ok: true, messages: [{ id: "mb", role: "assistant", content: "B", status: "done" }] }));
    await second;
    a.resolve(jsonResponse({ ok: true, messages: [{ id: "ma", role: "assistant", content: "A", status: "done" }] }));
    await first;

    const state = useAgentStore.getState();
    expect(state.conversationId).toBe("bbbbbbbbbbbbbbb");
    expect(state.messages.map((m) => m.content)).toEqual(["B"]);
  });

  it("历史响应晚于生成返回：不得覆盖生成中的消息", async () => {
    const history = deferred<MockResponse>();
    mocks.history.set("ccccccccccccccc", history.promise);
    const loading = useAgentStore.getState().loadConversation("ccccccccccccccc");

    mocks.chat.push(sseResponse(sse("生成回答 [S1]", [citation("工具箱", "docs/help/tools.md")])));
    await useAgentStore.getState().send("新问题");
    history.resolve(jsonResponse({ ok: true, messages: [{ id: "old", role: "assistant", content: "旧历史", status: "done" }] }));
    await loading;

    const state = useAgentStore.getState();
    expect(state.conversationId).toBe("conv00000000001");
    expect(state.messages.some((m) => m.content === "生成回答 [S1]")).toBe(true);
    expect(state.messages.some((m) => m.content === "旧历史")).toBe(false);
  });
});

it("切换账号即清空展柜对话，旧列表返回也不会串号", async () => {
  const store = useAgentStore.getState();
  store.syncOwner("alice");
  mocks.chat.push(sseResponse(sse("私有结果", [])));
  await store.send("我的展柜", {cabinet:{keyword:""}});
  expect(useAgentStore.getState().messages[0].content).toContain("【我的展柜】");
  const late = deferred<ReturnType<typeof jsonResponse>>();
  mocks.fetch.mockImplementationOnce(() => late.promise);
  const pending = store.refreshHistory();
  store.syncOwner("bob");
  late.resolve(jsonResponse({ok:true,conversations:[{id:"old",title:"秘密"}]}));
  await pending;
  expect(useAgentStore.getState()).toMatchObject({
    messages:[], conversations:[], streaming:false, conversationId:null, owner:"bob",
  });
});
