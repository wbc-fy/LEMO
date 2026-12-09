// @vitest-environment node
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import {
  chat,
  completionSummary,
  parseSse,
  settlementOf,
} from "../../scripts/lib/knowledge-bench-client.mjs";

const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

async function start(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

/** 可控时钟：读流时按脚本推进，避免毫秒抖动。 */
function fakeClock(steps: number[]) {
  let index = 0;
  return () => {
    const value = steps[Math.min(index, steps.length - 1)];
    index += 1;
    return value;
  };
}

describe("S3 压测客户端计时口径", () => {
  it("首次响应头 / 首个 chunk / start / 首个非空 text_delta / done / 完整响应分别记录", async () => {
    const encoder = new TextEncoder();
    const blocks = [
      `event: start\ndata: {"conversationId":"c"}\n\n`,
      `event: text_delta\ndata: {"text":""}\n\n`,
      `event: text_delta\ndata: {"text":"你好"}\n\n`,
      `event: done\ndata: {"messageId":"m"}\n\n`,
    ];
    let index = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (index >= blocks.length) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(blocks[index]));
        index += 1;
      },
    });
    const fakeFetch = async () => new Response(body, { status: 200 });
    /* 时钟序列：开始=0、响应头=10、每读一个 chunk 推进 10、结束=70 */
    const result = await chat({
      base: "http://fake",
      token: "t",
      message: "q",
      requestId: "req-bench-timing1",
      fetchImpl: fakeFetch as unknown as typeof fetch,
      clock: fakeClock([0, 10, 20, 30, 40, 50, 60, 70]),
    });
    expect(result.status).toBe(200);
    expect(result.clientHeadersMs).toBe(10);
    expect(result.clientFirstChunkMs).toBe(20);
    expect(result.startEventMs).toBe(20);
    expect(result.firstTextDeltaMs).toBe(40);
    expect(result.doneEventMs).toBe(50);
    expect(result.clientTotalMs).toBe(60);
    expect(result.completed).toBe(true);
    expect(result.doneSeen).toBe(true);
    expect(result.errorSeen).toBe(false);
    expect(result.text).toBe("你好");
  });

  it("SSE error 不算正常完成；HTTP 200 但无 done 也不算", async () => {
    const withError = await start((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`event: error\ndata: {"message":"boom"}\n\n`);
      res.end();
    });
    const errorResult = await chat({ base: withError, token: "t", message: "q", requestId: "req-bench-timing2" });
    expect(errorResult.status).toBe(200);
    expect(errorResult.errorSeen).toBe(true);
    expect(errorResult.completed).toBe(false);

    const noDone = await start((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`event: text_delta\ndata: {"text":"半截"}\n\n`);
      res.end();
    });
    const noDoneResult = await chat({ base: noDone, token: "t", message: "q", requestId: "req-bench-timing3" });
    expect(noDoneResult.status).toBe(200);
    expect(noDoneResult.doneSeen).toBe(false);
    expect(noDoneResult.completed).toBe(false);
  });

  it("取消：aborted=true、不标记完成，并保留已收到文本", async () => {
    const base = await start((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`event: start\ndata: {}\n\n`);
      res.write(`event: text_delta\ndata: {"text":"已收到"}\n\n`);
      /* 不结束，等待客户端取消 */
    });
    const result = await chat({
      base,
      token: "t",
      message: "q",
      requestId: "req-bench-cancel1",
      abortAfterMs: 50,
    });
    expect(result.aborted).toBe(true);
    expect(result.completed).toBe(false);
    expect(result.text).toBe("已收到");
  });

  it("完成统计区分 200/429/无 done；结算快照只保留账本字段", () => {
    const summary = completionSummary([
      { status: 200, doneSeen: true, errorSeen: false, completed: true },
      { status: 200, doneSeen: false, errorSeen: false, completed: false },
      { status: 429, doneSeen: false, errorSeen: false, completed: false },
      { status: 200, doneSeen: true, errorSeen: true, completed: false },
    ]);
    expect(summary).toEqual({
      total: 4,
      doneSeen: 2,
      errorSeen: 1,
      completed: 1,
      noDone: 2,
      statuses: { 200: 3, 429: 1 },
    });
    expect(settlementOf({ id: "r", state: "settled", settleStatus: "done", inputTokens: 1, outputTokens: 2, extra: "x" })).toEqual({
      state: "settled",
      settleStatus: "done",
      inputTokens: 1,
      outputTokens: 2,
    });
    expect(settlementOf(undefined)).toBeNull();
  });

  it("parseSse 忽略坏块", () => {
    expect(parseSse('event: start\ndata: {"a":1}\n\nevent: x\ndata: not-json\n\n')).toEqual([
      { event: "start", data: { a: 1 } },
    ]);
  });
});
