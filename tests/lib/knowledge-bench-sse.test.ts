import { describe, expect, it } from "vitest";

import {
  chat,
  citationAudit,
  extractCitationMarkers,
  parseSse,
} from "../../scripts/lib/knowledge-bench-client.mjs";

const encoder = new TextEncoder();

/** 用可控分片构造响应：每个 chunk 对应一次 reader.read()。 */
function sseResponse(chunks: string[]): Response {
  let index = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[index]));
      index += 1;
    },
  });
  return new Response(body, { status: 200 });
}

async function run(chunks: string[], extra: Record<string, unknown> = {}) {
  return chat({
    base: "http://fake",
    token: "t",
    message: "q",
    requestId: "req-sse-0001",
    fetchImpl: (async () => sseResponse(chunks)) as unknown as typeof fetch,
    ...extra,
  });
}

describe("R2 真实 SSE 分片解析", () => {
  it("事件跨 chunk 断开也能完整解析，且保留全部事件", async () => {
    /* 故意在 event 行、data 行、空行中间切开 */
    const chunks = [
      "event: start\ndata: {\"conversationId\":\"c1\"}\n",
      "\nevent: knowledge_status\ndata: {\"mode\":\"answer\",\"evidence_status\":\"sufficient\",\"hits\":2}\n\nevent: text_del",
      "ta\ndata: {\"text\":\"第一段\"}\n\nevent: text_delta\ndata: {\"text\":\"第二段\"}\n\n",
      "event: citations\ndata: {\"citations\":[{\"marker\":\"S1\",\"title\":\"t\",\"sourceId\":\"docs/help/search.md\"}]}\n\n",
      "event: done\ndata: {\"conversationId\":\"c1\",\"messageId\":\"m1\"}\n\n",
    ];
    const result = await run(chunks);
    expect(result.status).toBe(200);
    expect(result.completed).toBe(true);
    expect(result.doneSeen).toBe(true);
    expect(result.startEventMs).not.toBeNull();
    expect(result.doneEventMs).not.toBeNull();
    expect(result.text).toBe("第一段第二段");
    expect(result.eventCounts).toMatchObject({ start: 1, knowledge_status: 1, text_delta: 2, citations: 1, done: 1 });
    expect(result.knowledgeStatuses[0].data).toMatchObject({ mode: "answer", evidence_status: "sufficient", hits: 2 });
    expect(result.citations).toEqual([
      { marker: "S1", title: "t", sourceId: "docs/help/search.md" },
    ]);
  });

  it("只引用 S3：正文解析出 [3]，且与返回引用一致", async () => {
    const result = await run([
      "event: citations\ndata: {\"citations\":[{\"marker\":\"S1\"},{\"marker\":\"S3\"}]}\n\n",
      "event: text_delta\ndata: {\"text\":\"见 [S3] 的说明。\"}\n\n",
      "event: done\ndata: {}\n\n",
    ]);
    expect(result.citedMarkers).toEqual([3]);
    expect(result.citationAudit).toMatchObject({ cited: [3], returned: [1, 3], unknown: [], unused: [1] });
    expect(result.citationAudit.allResolved).toBe(true);
    /* 服务端返回了 2 条引用，但正文只用了 1 条：不能用"数组长度"当引用数 */
    expect(result.citations.length).toBe(2);
  });

  it("无引用：正文没有 [S*]，citations 事件也没发", async () => {
    const result = await run([
      "event: text_delta\ndata: {\"text\":\"这个问题不需要引用。\"}\n\n",
      "event: done\ndata: {}\n\n",
    ]);
    expect(result.citedMarkers).toEqual([]);
    expect(result.citations).toEqual([]);
    expect(result.citationAudit).toMatchObject({ cited: [], returned: [], unknown: [], allResolved: false });
  });

  it("虚假引用：[S9] 在正文里，但服务端没有返回 S9", async () => {
    const result = await run([
      "event: citations\ndata: {\"citations\":[{\"marker\":\"S1\"}]}\n\n",
      "event: text_delta\ndata: {\"text\":\"根据资料 [S9] 可以确定。\"}\n\n",
      "event: done\ndata: {}\n\n",
    ]);
    expect(result.citedMarkers).toEqual([9]);
    expect(result.citationAudit.unknown).toEqual([9]);
    expect(result.citationAudit.allResolved).toBe(false);
  });

  it("SSE error：即使有 done 也不算正常完成，错误被记录", async () => {
    const result = await run([
      "event: text_delta\ndata: {\"text\":\"半截\"}\n\n",
      "event: error\ndata: {\"message\":\"模型服务异常（502）\"}\n\n",
      "event: done\ndata: {}\n\n",
    ]);
    expect(result.errorSeen).toBe(true);
    expect(result.completed).toBe(false);
    expect(result.errors[0].message).toContain("502");
  });

  it("取消：aborted=true、不标记完成，已收到的事件仍保留", async () => {
    let index = 0;
    const chunks = ["event: start\ndata: {}\n\n", "event: text_delta\ndata: {\"text\":\"已收到\"}\n\n"];
    const cancelFetch = (async (_url: string, init?: RequestInit) => {
      let controller: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(inner) {
          controller = inner;
        },
        pull(inner) {
          if (index < chunks.length) {
            inner.enqueue(encoder.encode(chunks[index]));
            index += 1;
            return;
          }
          /* 之后不再产出，等待客户端取消 */
          return new Promise<void>(() => {});
        },
      });
      init?.signal?.addEventListener("abort", () => {
        try {
          controller.error(new DOMException("aborted", "AbortError"));
        } catch {
          /* 已关闭 */
        }
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    const result = await chat({
      base: "http://fake",
      token: "t",
      message: "q",
      requestId: "req-sse-cancel",
      abortAfterMs: 60,
      fetchImpl: cancelFetch,
    });
    expect(result.aborted).toBe(true);
    expect(result.completed).toBe(false);
    expect(result.text).toBe("已收到");
    expect(result.eventCounts).toMatchObject({ start: 1, text_delta: 1 });
  });

  it("S1–S10 边界：S10 合法、S11 与裸 [1] 不算协议引用", () => {
    expect(extractCitationMarkers("见 [S1] 与 [S10]")).toEqual([1, 10]);
    expect(extractCitationMarkers("见 [S11] 与 [1]")).toEqual([]);
    expect(extractCitationMarkers("[S2][S2][S3]")).toEqual([2, 3]);
    expect(parseSse("event: x\ndata: not-json\n\n")).toEqual([]);
  });

  it("citationAudit 对无 marker 字段的条目不计入已返回集合", () => {
    const audit = citationAudit([1], [{ marker: "S1" }, { title: "缺 marker" }, { marker: "S2" }]);
    expect(audit.returned).toEqual([1, 2]);
    expect(audit.unknown).toEqual([]);
  });
});
