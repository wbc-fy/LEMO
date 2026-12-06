import { describe, expect, it } from "vitest";
import { hitRateLimit, requestIp } from "../../src/lib/server/rateLimit";

describe("R-06 服务端限流", () => {
  it("固定窗口内超过上限 → false 并给出 Retry-After", () => {
    const key = "t:" + Math.random().toString(36).slice(2);
    expect(hitRateLimit(key, 2, 60_000).ok).toBe(true);
    expect(hitRateLimit(key, 2, 60_000).ok).toBe(true);
    const third = hitRateLimit(key, 2, 60_000);
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.retryAfter).toBeGreaterThan(0);
  });

  it("不同 key 独立计数", () => {
    const a = "a:" + Math.random().toString(36).slice(2);
    const b = "b:" + Math.random().toString(36).slice(2);
    expect(hitRateLimit(a, 1, 60_000).ok).toBe(true);
    expect(hitRateLimit(a, 1, 60_000).ok).toBe(false);
    expect(hitRateLimit(b, 1, 60_000).ok).toBe(true);
  });

  it("X-Forwarded-For 取最右端（Caddy 追加的真实对端）", () => {
    const req = new Request("http://example.test/", {
      headers: { "x-forwarded-for": "198.51.100.9, 203.0.113.7" },
    });
    expect(requestIp(req)).toBe("203.0.113.7");
  });

  it("取不到 IP 时回退 unknown（fail-closed 桶）", () => {
    expect(requestIp(new Request("http://example.test/"))).toBe("unknown");
  });
});
