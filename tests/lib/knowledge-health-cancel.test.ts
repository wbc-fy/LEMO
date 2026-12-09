import { describe, expect, it, vi } from "vitest";

import { createHealthChecker } from "../../src/lib/knowledge/health";

/**
 * S2：共享健康核验不得绑定首个调用方的取消信号。
 * 两个调用方共享同一个检查器：一个取消、一个正常完成。
 */

const CONFIG_SHA = "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601";
const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";
const expectation = { configSha256: CONFIG_SHA, indexVersion: INDEX_VERSION, engine: "hybrid" };

const healthBody = {
  status: "ok",
  mode: "formal",
  index_version: INDEX_VERSION,
  retrieval_engine: "hybrid",
  retrieval_config_sha256: CONFIG_SHA,
  retrieval_config_frozen: true,
  auth_health: "ok",
};

function delayedFetch(delayMs: number, body: unknown = healthBody) {
  return vi.fn(
    async () =>
      new Promise<Response>((resolve) =>
        setTimeout(() => resolve(new Response(JSON.stringify(body), { status: 200 })), delayMs),
      ),
  );
}

describe("S2 共享健康核验与取消", () => {
  it("两个调用方共享检查：一人取消不影响另一人拿到结果", async () => {
    const fetchImpl = delayedFetch(40);
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });

    const cancelled = new AbortController();
    const firstPromise = checker.check(cancelled.signal);
    const secondPromise = checker.check();
    setTimeout(() => cancelled.abort(), 10);

    const first = await firstPromise;
    const second = await secondPromise;

    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.reason).toBe("aborted");
    expect(second.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1); // 共享一次网络请求
  });

  it("取消方不得拿到可继续检索的健康结果", async () => {
    const fetchImpl = delayedFetch(30);
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });
    const controller = new AbortController();
    controller.abort();
    const verdict = await checker.check(controller.signal);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("aborted");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("用户取消不污染共享缓存：后续调用直接命中真实结果", async () => {
    const fetchImpl = delayedFetch(30);
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });

    const controller = new AbortController();
    const cancelledPromise = checker.check(controller.signal);
    setTimeout(() => controller.abort(), 5);
    const cancelled = await cancelledPromise;
    expect(cancelled.ok).toBe(false);

    // 共享检查仍在跑，完成后写缓存；下一次调用应命中缓存而不是再打服务
    await new Promise((resolve) => setTimeout(resolve, 60));
    const later = await checker.check();
    expect(later.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("invalidate 之后旧的在途结果不写回缓存", async () => {
    const resolvers: ((value: Response) => void)[] = [];
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    let clock = 0;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
    });

    const pending = checker.check();
    await Promise.resolve(); // 让 performCheck 进入 fetch
    // 模拟配置变更：让在途结果作废
    checker.invalidate();
    resolvers[0]?.(new Response(JSON.stringify(healthBody), { status: 200 }));
    const staleVerdict = await pending;

    clock += 6_000; // 越过失效冷却（若设置）
    // 旧结果不得命中缓存：必须发起新请求
    const second = checker.check();
    await Promise.resolve();
    resolvers[1]?.(new Response(JSON.stringify({ ...healthBody, status: "degraded" }), { status: 200 }));
    const verdict = await second;

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    // R5/T1：已失效世代的等待者不得拿到"可用于继续检索"的有效核验
    expect(staleVerdict.ok).toBe(false);
    if (!staleVerdict.ok) expect(staleVerdict.reason).toBe("invalidated");
    expect(verdict.ok).toBe(false); // 缓存没有被旧结果污染
  });

  it("invalidate 后新请求的结果可以正常写回", async () => {
    const fetchImpl = delayedFetch(5);
    let clock = 0;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
    });
    await checker.check();
    checker.invalidate();
    clock += 6_000; // 越过冷却
    const again = await checker.check();
    expect(again.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("健康响应体超限 → body_too_large（复用有界读取）", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("x".repeat(300 * 1024), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });
    const verdict = await checker.check();
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("body_too_large");
  });

  it("非 200 健康响应及时释放响应体", async () => {
    let cancelled = false;
    const fetchImpl = vi.fn(async () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("nope"));
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(body, { status: 503 });
    });
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });
    const verdict = await checker.check();
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("unavailable");
    // 允许异步取消落地
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cancelled).toBe(true);
  });
});
