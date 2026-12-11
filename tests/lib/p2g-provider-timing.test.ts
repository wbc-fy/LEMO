// @vitest-environment node
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { zhipuProvider } from "../../src/lib/agent/providers/zhipu";
import { ProviderError, type ProviderEvent } from "../../src/lib/agent/providers/types";

/**
 * R4：仅用 fake provider 验证分阶段超时分类（请求头前、SSE 前、首字前）。
 * 通过短 AbortSignal 触发，不等待 60s，不调用真实接口。
 */

const ROOT = process.cwd();
const ORIGINAL = { ...process.env };
const children: ChildProcess[] = [];

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("端口分配失败"));
        return;
      }
      const value = address.port;
      server.close(() => resolve(value));
    });
  });
}

async function waitHealth(port: number) {
  const started = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (res.ok) return;
    } catch {
      /* 未就绪 */
    }
    if (Date.now() - started > 8000) throw new Error("fake provider 未就绪");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function startFake(env: Record<string, string>): Promise<number> {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, "scripts", "fake-provider.mjs")], {
    cwd: ROOT,
    env: { ...process.env, ...env, FAKE_PROVIDER_PORT: String(port) },
    stdio: "ignore",
  });
  children.push(child);
  await waitHealth(port);
  return port;
}

async function drain(port: number, timeoutMs: number, controller?: AbortController): Promise<ProviderEvent[]> {
  process.env.LEMO_AI_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.LEMO_AI_API_KEY = "test-fake-key-0123456789abcdef";
  process.env.LEMO_AI_MODEL = "glm-4.7-flashx";
  process.env.LEMO_AI_FALLBACK_MODEL = "";
  delete process.env.LEMO_AI_EVAL_CALL_BUDGET;
  const request = { messages: [{ role: "user" as const, content: "hi" }], tools: [] };
  const events: ProviderEvent[] = [];
  const signal = controller ? controller.signal : AbortSignal.timeout(timeoutMs);
  for await (const event of zhipuProvider.complete(request as never, signal)) {
    events.push(event);
  }
  return events;
}

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL);
});

describe("Provider 分阶段超时（fake provider）", () => {
  it("响应头未到达 → headers_timeout", async () => {
    const port = await startFake({ FAKE_PROVIDER_HANG: "headers" });
    let caught: unknown;
    try {
      await drain(port, 150);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).timing).toMatchObject({
      stage: "headers_timeout",
      aborted: true,
      errorKind: "timeout",
      headersMs: null,
    });
  });

  it("响应头到达、无 SSE 数据 → sse_timeout", async () => {
    const port = await startFake({ FAKE_PROVIDER_HANG: "sse" });
    let caught: unknown;
    try {
      await drain(port, 150);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).timing).toMatchObject({
      stage: "sse_timeout",
      aborted: true,
      errorKind: "timeout",
      firstSseDataMs: null,
    });
  });

  it("SSE 数据到达、无文本增量 → text_timeout", async () => {
    const port = await startFake({ FAKE_PROVIDER_HANG: "text" });
    let caught: unknown;
    try {
      await drain(port, 150);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    const timing = (caught as ProviderError).timing;
    expect(timing).toMatchObject({ stage: "text_timeout", aborted: true, errorKind: "timeout", firstTextMs: null });
    expect(timing?.firstSseDataMs).not.toBeNull();
  });

  it("用户主动取消 ≠ 超时：errorKind=cancelled", async () => {
    const port = await startFake({ FAKE_PROVIDER_HANG: "headers" });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 150);
    let caught: unknown;
    try {
      await drain(port, 5000, controller);
    } catch (error) {
      caught = error;
    }
    expect((caught as ProviderError).timing).toMatchObject({
      stage: "headers_timeout",
      aborted: true,
      errorKind: "cancelled",
    });
    expect((caught as ProviderError).timing?.endedMs).not.toBeNull();
  });

  it("空流 → empty_stream，不伪装成正常完成", async () => {
    const port = await startFake({ FAKE_PROVIDER_HANG: "empty" });
    let caught: unknown;
    try {
      await drain(port, 5000);
    } catch (error) {
      caught = error;
    }
    expect((caught as ProviderError).timing).toMatchObject({
      stage: "empty_stream",
      errorKind: "stream_error",
    });
    expect((caught as ProviderError).timing?.endedMs).not.toBeNull();
  });

  it("提前 EOF（无 [DONE]）→ premature_eof，不伪装成正常完成", async () => {
    const port = await startFake({ FAKE_PROVIDER_HANG: "premature" });
    let caught: unknown;
    try {
      await drain(port, 5000);
    } catch (error) {
      caught = error;
    }
    expect((caught as ProviderError).timing).toMatchObject({
      stage: "premature_eof",
      errorKind: "stream_error",
    });
    expect((caught as ProviderError).timing?.endedMs).not.toBeNull();
  });

  it("正常结束 → done，并记录响应头/SSE/首字耗时", async () => {
    const port = await startFake({});
    const events = await drain(port, 5000);
    const timing = events.find((event) => event.kind === "timing");
    expect(timing?.kind).toBe("timing");
    if (timing?.kind === "timing") {
      expect(timing.timing.stage).toBe("done");
      expect(timing.timing.headersMs).not.toBeNull();
      expect(timing.timing.firstSseDataMs).not.toBeNull();
      expect(timing.timing.firstTextMs).not.toBeNull();
      expect(timing.timing.doneMs).not.toBeNull();
    }
  });
});
