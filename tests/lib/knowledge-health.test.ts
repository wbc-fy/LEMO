import { describe, expect, it, vi } from "vitest";

import { createHealthChecker, evaluateHealth, type HealthSnapshot } from "../../src/lib/knowledge/health";

const CONFIG_SHA = "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601";
const INDEX_VERSION = "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536";

const expectation = { configSha256: CONFIG_SHA, indexVersion: INDEX_VERSION, engine: "hybrid" };

const healthy: HealthSnapshot = {
  status: "ok",
  mode: "formal",
  indexVersion: INDEX_VERSION,
  engine: "hybrid",
  configSha256: CONFIG_SHA,
  configFrozen: true,
  authHealth: "ok",
};

const healthBody = {
  status: "ok",
  mode: "formal",
  index_version: INDEX_VERSION,
  retrieval_engine: "hybrid",
  retrieval_config_sha256: CONFIG_SHA,
  retrieval_config_frozen: true,
  auth_health: "ok",
};

describe("健康核验：逐项判定", () => {
  it("全部满足才算通过", () => {
    expect(evaluateHealth(healthy, expectation)).toBeNull();
  });

  it("逐项拒绝：degraded / mode / auth / engine / frozen / config / index", () => {
    const cases: [Partial<HealthSnapshot>, string][] = [
      [{ status: "degraded" }, "unavailable"],
      [{ mode: "fixture" }, "mode_mismatch"],
      [{ authHealth: "degraded" }, "auth_unhealthy"],
      [{ engine: "keyword" }, "engine_mismatch"],
      [{ configFrozen: false }, "config_not_frozen"],
      [{ configSha256: "deadbeef" }, "config_mismatch"],
      [{ indexVersion: "idx2.other" }, "index_mismatch"],
    ];
    for (const [patch, reason] of cases) {
      expect(evaluateHealth({ ...healthy, ...patch }, expectation)?.reason, reason).toBe(reason);
    }
  });
});

describe("健康核验：有界缓存（不在每轮请求里打服务）", () => {
  it("TTL 内只发一次网络请求", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(healthBody), { status: 200 }));
    let clock = 1_000;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
    });

    const first = await checker.check();
    expect(first.ok).toBe(true);
    for (let i = 0; i < 5; i++) {
      clock += 1_000;
      expect((await checker.check()).ok).toBe(true);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("TTL 过期后重新核验", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(healthBody), { status: 200 }));
    let clock = 0;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 5_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
    });
    await checker.check();
    clock += 6_000;
    await checker.check();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("并发核验去重：同时只发一次", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Promise<Response>((resolve) =>
          setTimeout(() => resolve(new Response(JSON.stringify(healthBody), { status: 200 })), 20),
        ),
    );
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });
    const results = await Promise.all([checker.check(), checker.check(), checker.check()]);
    expect(results.every((item) => item.ok)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("核验失败被缓存（不雪崩），invalidate 且冷却结束后可重检", async () => {
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 503 }));
    let clock = 0;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      ttlMs: 60_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => clock,
    });
    const first = await checker.check();
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.reason).toBe("unavailable");
    await checker.check();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    checker.invalidate({ cooldownMs: 5_000 });
    // 冷却期内不再打服务（避免 503 风暴）
    const cooled = await checker.check();
    expect(cooled.ok).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    clock += 6_000; // 越过冷却
    await checker.check();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("协议字段不合规 → schema_error（不把脏健康数据当通过）", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ status: "weird" }), { status: 200 }));
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 0,
    });
    const verdict = await checker.check();
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("schema_error");
  });

  it("超时被识别为 timeout", async () => {
    const fetchImpl = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as unknown as typeof fetch;
    const checker = createHealthChecker({
      baseUrl: "http://kb.test",
      expectation,
      timeoutMs: 100,
      fetchImpl,
      now: () => 0,
    });
    const verdict = await checker.check();
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("timeout");
  });
});
