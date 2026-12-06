/** R-06：Turnstile 路由的浏览器限流 vs PB 内部共享 IP 豁免。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

async function post(headers: Record<string, string>) {
  const { POST } = await import("../../src/app/api/turnstile/verify/route");
  return POST(new Request("http://web.test/api/turnstile/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ token: "cf-token" }),
  }));
}

describe("Turnstile 路由", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.TURNSTILE_SECRET = "real-secret";
    process.env.LEMO_SECURITY_STRICT = "1";
    process.env.LEMO_INTERNAL_SECRET = "internal-secret-value";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.TURNSTILE_SECRET;
    delete process.env.LEMO_SECURITY_STRICT;
    delete process.env.LEMO_INTERNAL_SECRET;
  });

  it("严格模式缺 secret → 503（fail-closed）", async () => {
    delete process.env.TURNSTILE_SECRET;
    vi.resetModules();
    const res = await post({ "x-forwarded-for": "198.51.100.50" });
    expect(res.status).toBe(503);
  });

  it("浏览器直连同 IP 高频 → 429", async () => {
    const ip = "198.51.100.51";
    let last = 0;
    for (let i = 0; i < 25; i += 1) {
      last = (await post({ "x-forwarded-for": ip })).status;
    }
    expect(last).toBe(429);
  });

  it("PB 内部凭证（共享容器 IP）不被浏览器限流误伤", async () => {
    const ip = "198.51.100.52";
    let last = 0;
    for (let i = 0; i < 40; i += 1) {
      last = (await post({
        "x-forwarded-for": ip,
        "x-lemo-internal-key": "internal-secret-value",
      })).status;
    }
    expect(last).toBe(200);
  });

  it("内部凭证错误 → 仍按浏览器限流", async () => {
    const ip = "198.51.100.53";
    let last = 0;
    for (let i = 0; i < 25; i += 1) {
      last = (await post({
        "x-forwarded-for": ip,
        "x-lemo-internal-key": "wrong-value",
      })).status;
    }
    expect(last).toBe(429);
  });
});
