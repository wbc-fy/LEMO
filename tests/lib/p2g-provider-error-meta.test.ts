// @vitest-environment node
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { zhipuProvider } from "../../src/lib/agent/providers/zhipu";
import { ProviderError } from "../../src/lib/agent/providers/types";

/**
 * 用隔离 fake provider 验证：429 的供应商业务错误码与 Retry-After
 * 会被脱敏保留到 ProviderError，供运行器识别限流原因。**不调用真实接口。**
 */

const ORIGINAL = { ...process.env };
const ROOT = process.cwd();
let child: ChildProcess | null = null;
let port = 0;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("无法分配端口"));
        return;
      }
      const value = address.port;
      server.close(() => resolve(value));
    });
  });
}

async function waitForHealth(deadlineMs = 8000) {
  const started = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (res.ok) return;
    } catch {
      /* 未就绪 */
    }
    if (Date.now() - started > deadlineMs) throw new Error("fake provider 未就绪");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function drain() {
  const request = { messages: [{ role: "user" as const, content: "hi" }], tools: [] };
  for await (const _event of zhipuProvider.complete(request as never, new AbortController().signal)) {
    /* 消费到底：本用例预期在第一个事件前抛错 */
  }
}

beforeAll(async () => {
  port = await freePort();
  child = spawn(process.execPath, [path.join(ROOT, "scripts", "fake-provider.mjs")], {
    cwd: ROOT,
    env: {
      ...process.env,
      FAKE_PROVIDER_PORT: String(port),
      FAKE_PROVIDER_PRIMARY_429: "1",
      FAKE_PROVIDER_429_CODE: "1305",
      FAKE_PROVIDER_429_TYPE: "rate_limit",
      FAKE_PROVIDER_RETRY_AFTER: "7",
    },
    stdio: "ignore",
  });
  await waitForHealth();
});

afterAll(() => {
  child?.kill();
  child = null;
});

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL);
});

describe("Provider 429 错误元数据（fake provider）", () => {
  it("保留业务错误码与 Retry-After，不保留响应原文", async () => {
    process.env.LEMO_AI_BASE_URL = `http://127.0.0.1:${port}/v1`;
    process.env.LEMO_AI_API_KEY = "test-fake-key-0123456789abcdef";
    process.env.LEMO_AI_MODEL = "glm-4.7-flash";
    process.env.LEMO_AI_FALLBACK_MODEL = "";
    delete process.env.LEMO_AI_EVAL_CALL_BUDGET;

    let caught: unknown;
    try {
      await drain();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect(caught).toMatchObject({
      status: 429,
      providerCode: "1305",
      providerType: "rate_limit",
      retryAfterMs: 7000,
    });
    expect(String((caught as Error).message)).not.toContain("fake provider 主模型繁忙");
  });
});
