// @vitest-environment node
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  providerCallStats,
  resetProviderCallStats,
} from "../../src/lib/agent/provider-stats";
import { zhipuProvider } from "../../src/lib/agent/providers/zhipu";
import { ProviderError } from "../../src/lib/agent/providers/types";

/**
 * 2026-12-14 生产整改：空回落必须是"禁止回落"。
 *
 * 之前的 compose `${LEMO_AI_FALLBACK_MODEL:-…}` 会在显式置空时恢复默认模型；
 * 代码层 `?? "glm-4-flash-250414"` 也会在未设置时恢复默认。两者叠加 =
 * "我明明置空了，线上仍在用未授权回落模型"。
 *
 * 本用例用隔离 fake provider 证明：回落为空时，主模型 429 / 5xx 都**只调用主模型一次**，
 * 然后把错误原样上抛；只有显式配置回落时才发生第二次调用。不调用真实接口。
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

async function drain(question: string) {
  const request = { messages: [{ role: "user" as const, content: question }], tools: [] };
  const events: unknown[] = [];
  for await (const event of zhipuProvider.complete(request as never, new AbortController().signal)) {
    events.push(event);
  }
  return events;
}

function configure(overrides: Record<string, string>) {
  process.env.LEMO_AI_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.LEMO_AI_API_KEY = "test-fake-key-0123456789abcdef";
  process.env.LEMO_AI_MODEL = "glm-4.7-flash";
  delete process.env.LEMO_AI_EVAL_CALL_BUDGET;
  Object.assign(process.env, overrides);
}

beforeAll(async () => {
  port = await freePort();
  child = spawn(process.execPath, [path.join(ROOT, "scripts", "fake-provider.mjs")], {
    cwd: ROOT,
    env: {
      ...process.env,
      FAKE_PROVIDER_PORT: String(port),
      FAKE_PROVIDER_PRIMARY_429: "0",
      FAKE_PROVIDER_PRIMARY_500: "0",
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
  resetProviderCallStats();
});

describe("空回落 = 禁止回落（fake provider）", () => {
  it("置空后主模型 429：不调用回落，错误原样上抛", async () => {
    configure({ LEMO_AI_FALLBACK_MODEL: "" });
    let caught: unknown;
    try {
      await drain("[429]");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(429);
    const stats = providerCallStats();
    expect(stats.primaryCalls).toBe(1);
    expect(stats.fallbackCalls).toBe(0);
    expect(stats.fallbackTriggered).toBe(0);
  });

  it("置空后主模型 5xx：不调用回落，错误原样上抛", async () => {
    configure({ LEMO_AI_FALLBACK_MODEL: "" });
    let caught: unknown;
    try {
      await drain("[500]");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(500);
    const stats = providerCallStats();
    expect(stats.primaryCalls).toBe(1);
    expect(stats.fallbackCalls).toBe(0);
    expect(stats.fallbackTriggered).toBe(0);
  });

  it("未设置回落（undefined）同样视为禁止回落（代码层没有默认模型）", async () => {
    configure({});
    delete process.env.LEMO_AI_FALLBACK_MODEL;
    let caught: unknown;
    try {
      await drain("[429]");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect(providerCallStats().fallbackCalls).toBe(0);
  });

  it("显式配置回落时才会发生第二次调用（阳性对照，证明用例本身有效）", async () => {
    configure({ LEMO_AI_FALLBACK_MODEL: "glm-4-flash-250414" });
    const events = await drain("[429]");
    expect(events.some((event) => (event as { kind?: string }).kind === "text")).toBe(true);
    const stats = providerCallStats();
    expect(stats.primaryCalls).toBe(1);
    expect(stats.fallbackCalls).toBe(1);
    expect(stats.fallbackTriggered).toBe(1);
  });
});
