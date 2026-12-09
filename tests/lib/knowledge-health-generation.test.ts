import { describe, expect, it, vi } from "vitest";

import { createHealthChecker } from "../../src/lib/knowledge/health";

/**
 * T1：健康核验的世代竞争。
 * 旧世代的在途请求完成时，不得清除新世代的 inflight、不得写回缓存、
 * 也不得让取消方拿到可用于继续检索的成功核验。
 */

const CONFIG_SHA = "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601";
const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";
const expectation = { configSha256: CONFIG_SHA, indexVersion: INDEX_VERSION, engine: "hybrid" };

const healthyBody = {
  status: "ok",
  mode: "formal",
  index_version: INDEX_VERSION,
  retrieval_engine: "hybrid",
  retrieval_config_sha256: CONFIG_SHA,
  retrieval_config_frozen: true,
  auth_health: "ok",
};

/** 可控 fetch：每个请求挂起，由测试决定何时、以何结果完成 */
function manualFetch() {
  const resolvers: ((value: Response) => void)[] = [];
  const impl = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        resolvers.push(resolve);
      }),
  );
  return { impl, resolvers };
}

describe("T1 健康核验世代竞争", () => {
  it("旧世代完成后：不清除新世代 inflight、不写回缓存", async () => {
    const { impl, resolvers } = manualFetch();
    let clock = 0;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: impl as unknown as typeof fetch,
      now: () => clock,
    });

    // 第一代：请求 1 在途
    const firstGeneration = checker.check();
    await Promise.resolve();
    expect(impl).toHaveBeenCalledTimes(1);

    // 配置变更 → invalidate；随后发起第二代
    checker.invalidate();
    clock += 1_000;
    const secondGeneration = checker.check();
    await Promise.resolve();
    expect(impl).toHaveBeenCalledTimes(2);

    // 旧世代（请求 1）先完成：返回 degraded 的"旧结论"
    resolvers[0]?.(new Response(JSON.stringify({ ...healthyBody, status: "degraded" }), { status: 200 }));
    const stale = await firstGeneration;
    expect(stale.ok).toBe(false);

    // 关键断言：旧世代不得清除新世代的 inflight
    const thirdCaller = checker.check();
    await Promise.resolve();
    expect(impl).toHaveBeenCalledTimes(2); // 仍复用第二代在途请求，没有第 3 次请求

    // 新世代完成：应写回缓存并让所有等待者拿到真实结果
    resolvers[1]?.(new Response(JSON.stringify(healthyBody), { status: 200 }));
    const fresh = await secondGeneration;
    const alsoFresh = await thirdCaller;
    expect(fresh.ok).toBe(true);
    expect(alsoFresh.ok).toBe(true);

    // 缓存已写回：TTL 内不再发请求
    clock += 1_000;
    const cached = await checker.check();
    expect(cached.ok).toBe(true);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it("旧世代失败不污染缓存；新世代成功结果生效", async () => {
    const { impl, resolvers } = manualFetch();
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: impl as unknown as typeof fetch,
      now: () => 0,
    });

    const first = checker.check();
    await Promise.resolve();
    checker.invalidate();
    const second = checker.check();
    await Promise.resolve();

    resolvers[0]?.(new Response("boom", { status: 503 }));
    expect((await first).ok).toBe(false);

    resolvers[1]?.(new Response(JSON.stringify(healthyBody), { status: 200 }));
    expect((await second).ok).toBe(true);

    const cached = await checker.check();
    expect(cached.ok).toBe(true);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it("取消的调用方在世代交错后仍拿不到成功结果", async () => {
    const { impl, resolvers } = manualFetch();
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      fetchImpl: impl as unknown as typeof fetch,
      now: () => 0,
    });

    const controller = new AbortController();
    const cancelledCaller = checker.check(controller.signal);
    await Promise.resolve();
    controller.abort();
    const cancelled = await cancelledCaller;
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.reason).toBe("aborted");

    // 共享请求随后完成：缓存写回，但取消方已经拿到不可用结论
    resolvers[0]?.(new Response(JSON.stringify(healthyBody), { status: 200 }));
    const later = await checker.check();
    expect(later.ok).toBe(true);
    expect(cancelled.ok).toBe(false);
  });
});
