import { afterEach, describe, expect, it } from "vitest";

import { GET } from "../../src/app/api/agent/diagnostics/route";
import { providerBudgetState, resetProviderBudget } from "../../src/lib/agent/eval-budget";

/**
 * S1：诊断端点必须默认关闭、不公开、不泄露凭据。
 *
 * 这些断言防止"为了评测方便"把内部状态开成公开接口。
 */

const ORIGINAL = { ...process.env };
const KEYS = [
  "LEMO_AGENT_DIAGNOSTICS",
  "LEMO_INTERNAL_SECRET",
  "LEMO_AI_API_KEY",
  "LEMO_AI_KEY_SCOPE",
  "LEMO_AI_MODEL",
  "LEMO_AI_FALLBACK_MODEL",
  "LEMO_AI_EVAL_CALL_BUDGET",
  "LEMO_KNOWLEDGE_ENABLED",
  "LEMO_KNOWLEDGE_MODE",
  "LEMO_KNOWLEDGE_URL",
  "LEMO_KNOWLEDGE_GRAY_PERCENT",
  "LEMO_KNOWLEDGE_GRAY_ALLOWLIST",
  "LEMO_KNOWLEDGE_GRAY_SALT",
  "LEMO_BUILD_HEAD",
];

afterEach(() => {
  for (const key of KEYS) {
    if (key in ORIGINAL) process.env[key] = ORIGINAL[key];
    else delete process.env[key];
  }
  resetProviderBudget();
});

function call(headers: Record<string, string> = {}) {
  return GET(new Request("http://127.0.0.1:3000/api/agent/diagnostics", { headers }));
}

describe("S1 诊断端点访问控制", () => {
  it("默认关闭：未设 LEMO_AGENT_DIAGNOSTICS 时返回 404", async () => {
    delete process.env.LEMO_AGENT_DIAGNOSTICS;
    process.env.LEMO_INTERNAL_SECRET = "secret-0123456789";
    const res = await call({ "x-lemo-internal-key": "secret-0123456789" });
    expect(res.status).toBe(404);
  });

  it("开了开关但没配内部凭证 → 503（绝不放行）", async () => {
    process.env.LEMO_AGENT_DIAGNOSTICS = "1";
    delete process.env.LEMO_INTERNAL_SECRET;
    const res = await call();
    expect(res.status).toBe(503);
  });

  it("凭证不对 → 401；凭证正确 → 200", async () => {
    process.env.LEMO_AGENT_DIAGNOSTICS = "1";
    process.env.LEMO_INTERNAL_SECRET = "secret-0123456789";
    expect((await call({ "x-lemo-internal-key": "wrong" })).status).toBe(401);
    const ok = await call({ "x-lemo-internal-key": "secret-0123456789" });
    expect(ok.status).toBe(200);
  });

  it("响应不包含密钥本身，只给 12 位指纹；并报告评测预算状态", async () => {
    process.env.LEMO_AGENT_DIAGNOSTICS = "1";
    process.env.LEMO_INTERNAL_SECRET = "secret-0123456789";
    process.env.LEMO_AI_API_KEY = "test-key-0123456789abcdef";
    process.env.LEMO_AI_KEY_SCOPE = "test";
    process.env.LEMO_AI_EVAL_CALL_BUDGET = "7";
    process.env.LEMO_BUILD_HEAD = "abc1234";
    resetProviderBudget();

    const res = await call({ "x-lemo-internal-key": "secret-0123456789" });
    const body = (await res.json()) as Record<string, any>;
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("test-key-0123456789abcdef");
    expect(body.agent.keyFingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(body.agent.keyScope).toBe("test");
    expect(body.agent.evalBudget).toMatchObject({ enabled: true, limit: 7, used: 0, remaining: 7 });
    expect(body.build.head).toBe("abc1234");
    expect(providerBudgetState().limit).toBe(7);
  });

  it("空回落显示为空；灰度只自述百分比/白名单人数/盐是否配置，不泄露 uid 与盐", async () => {
    process.env.LEMO_AGENT_DIAGNOSTICS = "1";
    process.env.LEMO_INTERNAL_SECRET = "secret-0123456789";
    process.env.LEMO_AI_FALLBACK_MODEL = "   ";
    process.env.LEMO_KNOWLEDGE_GRAY_PERCENT = "10";
    process.env.LEMO_KNOWLEDGE_GRAY_ALLOWLIST = "u_allow_0000001,u_allow_0000002";
    process.env.LEMO_KNOWLEDGE_GRAY_SALT = "salt-must-not-leak";

    const res = await call({ "x-lemo-internal-key": "secret-0123456789" });
    const body = (await res.json()) as Record<string, any>;
    expect(body.agent.fallbackModel).toBe("");
    expect(body.knowledge.gray).toEqual({ percent: 10, allowlistCount: 2, saltConfigured: true });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("salt-must-not-leak");
    expect(serialized).not.toContain("u_allow_0000001");
    expect(serialized).not.toContain("u_allow_0000002");
  });
});
