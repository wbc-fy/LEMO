// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  APPROVED_TEST_PROVIDERS,
  REAL_PROVIDER_HOSTS,
  checkAuthorization,
  checkCapacity,
  checkLocalTarget,
  checkSmokeScope,
  loadGroups,
  verifyConditions,
} from "../../scripts/p2g-eval-runner.mjs";

const baseEnv = {
  P2G_EVAL_APPROVED: "1",
  P2G_EVAL_KEY_SCOPE: "test",
  P2G_EVAL_PROVIDER: "zhipu",
  P2G_EVAL_ACK_DOCS_EGRESS: "1",
  P2G_EVAL_MAX_REQUESTS: "60",
  P2G_EVAL_MAX_PROVIDER_CALLS: "40",
  P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: "0123456789ab",
  P2G_EVAL_PRICE_IN_PER_MTOK: "1",
  P2G_EVAL_PRICE_OUT_PER_MTOK: "2",
  P2G_EVAL_BUDGET_CNY: "50",
  P2G_EVAL_BUDGET_APPROVED: "1",
  P2G_EXPECT_PROVIDER: "zhipu",
  P2G_EXPECT_MODEL: "glm-4.7-flash",
  P2G_EXPECT_HEAD: "abc1234",
  P2G_EXPECT_MAX_OUTPUT_TOKENS: "2048",
  P2G_EXPECT_TIMEOUT_MS: "60000",
  P2G_EXPECT_INDEX_VERSION: "idx2.x",
  P2G_EXPECT_CONFIG_SHA256: "f".repeat(64),
  P2G_EXPECT_ENGINE: "hybrid",
  LEMO_AI_API_KEY: "test-key-0123456789abcdef",
};

/** 一个"条件全部正确"的被测服务自述。 */
function goodDiagnostics(overrides = {}) {
  return {
    build: { head: "abc1234", nodeEnv: "test" },
    agent: {
      enabled: true,
      provider: "zhipu",
      model: "glm-4.7-flash",
      fallbackModel: "",
      baseUrlHost: "open.bigmodel.cn",
      maxOutputTokens: 2048,
      timeoutMs: 60000,
      dailyLimit: 20,
      globalDailyLimit: 100,
      keyConfigured: true,
      keyFingerprint: "0123456789ab",
      keyScope: "test",
      calls: {},
      evalBudget: { enabled: true, limit: 40, used: 0, remaining: 40, blocked: 0 },
    },
    knowledge: {
      enabled: true,
      mode: "answer",
      baseUrlHost: "knowledge:8091",
      timeoutMs: 1500,
      topK: 5,
      expected: { indexVersion: "idx2.x", configSha256: "f".repeat(64), engine: "hybrid" },
    },
    index: {
      reachable: true,
      statusField: "ok",
      mode: "formal",
      indexVersion: "idx2.x",
      retrievalConfigSha256: "f".repeat(64),
      retrievalEngine: "hybrid",
      docs: 20,
      chunks: 59,
      vectors: 59,
      authHealth: "ok",
    },
    ...overrides,
  };
}

const expectAll = {
  provider: "zhipu",
  model: "glm-4.7-flash",
  maxOutputTokens: 2048,
  timeoutMs: 60000,
  head: "abc1234",
  indexVersion: "idx2.x",
  configSha256: "f".repeat(64),
  engine: "hybrid",
};

const codes = (result: { blockers: { code: string }[] }) => result.blockers.map((item) => item.code);

describe("R1 授权守卫", () => {
  it("空环境 BLOCKED 并逐项给码", () => {
    const result = checkAuthorization({});
    expect(result.ok).toBe(false);
    expect(codes(result)).toEqual(
      expect.arrayContaining(["approval", "key_scope", "provider", "egress_ack", "api_key", "max_requests"]),
    );
  });

  it("生产用途授权不能替代测试用途授权", () => {
    expect(codes(checkAuthorization({ ...baseEnv, P2G_EVAL_KEY_SCOPE: "production" }))).toContain("key_scope");
  });

  it("未审查供应商、占位密钥、非法上限都被拒", () => {
    expect(codes(checkAuthorization({ ...baseEnv, P2G_EVAL_PROVIDER: "unknown" }))).toContain("provider");
    expect(codes(checkAuthorization({ ...baseEnv, LEMO_AI_API_KEY: "changeme" }))).toContain("api_key");
    expect(codes(checkAuthorization({ ...baseEnv, P2G_EVAL_MAX_REQUESTS: "0" }))).toContain("max_requests");
    expect(codes(checkAuthorization({ ...baseEnv, P2G_EVAL_MAX_REQUESTS: "5000" }))).toContain("max_requests");
  });

  it("免费档允许明确的 0 元预算；付费单价下 0 预算被拒", () => {
    const free = checkAuthorization({
      ...baseEnv,
      P2G_EVAL_PRICE_IN_PER_MTOK: "0",
      P2G_EVAL_PRICE_OUT_PER_MTOK: "0",
      P2G_EVAL_BUDGET_CNY: "0",
    });
    expect(free.ok).toBe(true);
    expect(free.config.freeTier).toBe(true);
    expect(free.config.budgetCny).toBe(0);

    expect(
      codes(checkAuthorization({ ...baseEnv, P2G_EVAL_BUDGET_CNY: "0" })),
    ).toContain("budget_cny");
    expect(
      codes(checkAuthorization({ ...baseEnv, P2G_EVAL_BUDGET_CNY: "-1" })),
    ).toContain("budget_cny");
  });

  it("Smoke 只允许已授权档位，拒绝其它模型与任何回落开关", () => {
    const base = { groups: ["regression"], limit: 8, knowledgeMode: "off", env: { P2G_EVAL_SMOKE: "1" } };
    expect(checkSmokeScope(base).ok).toBe(true);
    expect(
      checkSmokeScope({ ...base, env: { P2G_EVAL_SMOKE: "1", P2G_EXPECT_MODEL: "glm-4.7-flash" } }).ok,
    ).toBe(true);
    expect(
      checkSmokeScope({ ...base, env: { P2G_EVAL_SMOKE: "1", P2G_EXPECT_MODEL: "glm-4.7-flashx" } }).ok,
    ).toBe(true);
    expect(
      checkSmokeScope({ ...base, env: { P2G_EVAL_SMOKE: "1", P2G_EXPECT_MODEL: "glm-4-plus" } }).blockers.map(
        (item) => item.code,
      ),
    ).toContain("smoke_model_not_allowed");
    expect(
      checkSmokeScope({ ...base, env: { P2G_EVAL_SMOKE: "1", P2G_EVAL_ALLOW_FALLBACK: "1" } }).blockers.map(
        (item) => item.code,
      ),
    ).toContain("smoke_fallback_forbidden");
  });

  it("Smoke 条件下被测服务配了回落也拒绝（即使 ALLOW_FALLBACK=1）", () => {
    const diag = goodDiagnostics();
    diag.agent.fallbackModel = "glm-4-flash-250414";
    const blocked = verifyConditions({
      diagnostics: diag,
      mode: "answer",
      expect: expectAll,
      env: { P2G_EVAL_ALLOW_FALLBACK: "1", P2G_EVAL_SMOKE: "1" },
    });
    expect(codes(blocked)).toContain("server_fallback_configured");
  });

  it("全部满足才放行，且配置不回显密钥", () => {
    const result = checkAuthorization(baseEnv);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result.config)).not.toContain(baseEnv.LEMO_AI_API_KEY);
    expect(APPROVED_TEST_PROVIDERS).toContain("zhipu");
  });
});

describe("R1 目标 URL：协议/凭据/路径/重定向", () => {
  it("只允许本机 http(s) 且无凭据、无路径、无 query", () => {
    expect(checkLocalTarget("http://127.0.0.1:3000").ok).toBe(true);
    expect(checkLocalTarget("http://localhost:8090").ok).toBe(true);
    const bad = [
      ["https://lemo67.com", "target_host"],
      ["ftp://127.0.0.1:3000", "target_protocol"],
      ["http://user:pass@127.0.0.1:3000", "target_credentials"],
      ["http://127.0.0.1:3000/api", "target_path"],
      ["http://127.0.0.1:3000/?a=1", "target_path"],
      ["", "target_empty"],
      ["not-a-url", "target_invalid"],
    ];
    for (const [url, code] of bad) {
      const result = checkLocalTarget(url);
      expect(result.ok, url).toBe(false);
      expect(result.code, url).toBe(code);
    }
  });
});

describe("R1 实验条件核验（读被测服务自述，不信运行器自述）", () => {
  it("条件一致时通过", () => {
    const result = verifyConditions({ diagnostics: goodDiagnostics(), mode: "answer", expect: expectAll });
    expect(result).toEqual({ ok: true, blockers: [] });
  });

  it("被测服务实际模式与指定不一致必须拒绝", () => {
    const result = verifyConditions({
      diagnostics: goodDiagnostics({ knowledge: { ...goodDiagnostics().knowledge, mode: "off", enabled: false } }),
      mode: "answer",
      expect: expectAll,
    });
    expect(codes(result)).toContain("server_mode_mismatch");
  });

  it("被测服务声明的模型/参数与期望不一致必须拒绝", () => {
    const diag = goodDiagnostics();
    diag.agent.model = "glm-4-flash-250414";
    diag.agent.maxOutputTokens = 1024;
    const result = verifyConditions({ diagnostics: diag, mode: "answer", expect: expectAll });
    expect(codes(result)).toEqual(expect.arrayContaining(["server_model_mismatch", "server_max_tokens_mismatch"]));
  });

  it("生产凭据：keyScope 不是 test 或被显式禁止的指纹都要拒绝", () => {
    const diag = goodDiagnostics();
    diag.agent.keyScope = "production";
    const scope = verifyConditions({ diagnostics: diag, mode: "answer", expect: expectAll });
    expect(codes(scope)).toContain("server_key_scope");

    const forbidden = verifyConditions({
      diagnostics: goodDiagnostics(),
      mode: "answer",
      expect: expectAll,
      env: { P2G_EVAL_FORBIDDEN_KEY_FINGERPRINTS: "0123456789ab" },
    });
    expect(codes(forbidden)).toContain("forbidden_key_fingerprint");
  });

  it("默认禁止回落参与 A/B；显式允许后需自行标注不可比", () => {
    const diag = goodDiagnostics();
    diag.agent.fallbackModel = "glm-4-flash-250414";
    const blocked = verifyConditions({ diagnostics: diag, mode: "answer", expect: expectAll });
    expect(codes(blocked)).toContain("server_fallback_configured");
    const allowed = verifyConditions({
      diagnostics: diag,
      mode: "answer",
      expect: expectAll,
      env: { P2G_EVAL_ALLOW_FALLBACK: "1" },
    });
    expect(codes(allowed)).not.toContain("server_fallback_configured");
  });

  it("索引身份/计数/鉴权/配置指纹不符必须拒绝", () => {
    const diag = goodDiagnostics();
    diag.index.indexVersion = "idx2.other";
    diag.index.mode = "test";
    diag.index.authHealth = "unhealthy";
    diag.index.chunks = 60;
    diag.index.retrievalConfigSha256 = "0".repeat(64);
    const result = verifyConditions({ diagnostics: diag, mode: "answer", expect: expectAll });
    expect(codes(result)).toEqual(
      expect.arrayContaining([
        "index_identity_mismatch",
        "index_not_formal",
        "index_auth_unhealthy",
        "index_counts_mismatch",
        "config_sha_mismatch",
      ]),
    );
  });

  it("off 模式不要求索引可达，但模式必须真的是 off", () => {
    const diag = goodDiagnostics({ knowledge: { ...goodDiagnostics().knowledge, mode: "off", enabled: false }, index: null });
    expect(verifyConditions({ diagnostics: diag, mode: "off", expect: expectAll }).ok).toBe(true);
  });

  it("代码 HEAD 缺失或不一致必须拒绝", () => {
    const missing = goodDiagnostics({ build: { head: null } });
    expect(codes(verifyConditions({ diagnostics: missing, mode: "answer", expect: expectAll }))).toContain("build_head_missing");
    const wrong = goodDiagnostics({ build: { head: "deadbee" } });
    expect(codes(verifyConditions({ diagnostics: wrong, mode: "answer", expect: expectAll }))).toContain("build_head_mismatch");
  });

  it("drill 模式必须命中显式白名单，而不是只躲开真实域名", () => {
    const real = goodDiagnostics();
    expect(
      codes(verifyConditions({ diagnostics: real, mode: "answer", expect: {}, drill: true })),
    ).toContain("drill_real_provider");
    const fake = goodDiagnostics();
    fake.agent.baseUrlHost = "fake:9999";
    /* 没给白名单 → 仍然拒绝 */
    expect(codes(verifyConditions({ diagnostics: fake, mode: "answer", expect: {}, drill: true }))).toContain(
      "drill_allowlist_missing",
    );
    /* 命中白名单 → 通过 */
    expect(
      verifyConditions({
        diagnostics: fake,
        mode: "answer",
        expect: {},
        drill: true,
        env: { P2G_EVAL_DRILL_PROVIDER_HOSTS: "fake:9999" },
      }).ok,
    ).toBe(true);
    /* 不在白名单 → 拒绝 */
    expect(
      codes(
        verifyConditions({
          diagnostics: fake,
          mode: "answer",
          expect: {},
          drill: true,
          env: { P2G_EVAL_DRILL_PROVIDER_HOSTS: "other:9999" },
        }),
      ),
    ).toContain("drill_provider_not_allowed");
    expect(REAL_PROVIDER_HOSTS).toContain("open.bigmodel.cn");
  });
});

describe("S1 真实调用授权与预算核验", () => {
  it("密钥指纹必须等于获授权测试指纹", () => {
    const ok = verifyConditions({ diagnostics: goodDiagnostics(), mode: "answer", expect: expectAll, env: baseEnv });
    expect(ok.ok).toBe(true);
    const wrong = verifyConditions({
      diagnostics: goodDiagnostics(),
      mode: "answer",
      expect: expectAll,
      env: { ...baseEnv, P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: "deadbeef0000" },
    });
    expect(codes(wrong)).toContain("key_fingerprint_mismatch");
  });

  it("真实模式只允许已批准的供应商地址", () => {
    const diag = goodDiagnostics();
    diag.agent.baseUrlHost = "evil.example.com";
    expect(
      codes(verifyConditions({ diagnostics: diag, mode: "answer", expect: expectAll, env: baseEnv })),
    ).toContain("provider_host_not_approved");
  });

  it("被测服务未启用/未匹配评测预算 → 拒绝", () => {
    const disabled = goodDiagnostics();
    disabled.agent.evalBudget = { enabled: false, limit: 0, used: 0, remaining: 0, blocked: 0 };
    expect(
      codes(verifyConditions({ diagnostics: disabled, mode: "answer", expect: expectAll, env: baseEnv })),
    ).toContain("server_budget_disabled");

    const mismatch = goodDiagnostics();
    mismatch.agent.evalBudget = { enabled: true, limit: 5, used: 0, remaining: 5, blocked: 0 };
    expect(
      codes(verifyConditions({ diagnostics: mismatch, mode: "answer", expect: expectAll, env: baseEnv })),
    ).toContain("server_budget_mismatch");
  });

  it("规划请求超过 Provider 调用预算 → 拒绝（不只是截断题目）", () => {
    const result = checkCapacity({
      planned: 120,
      agent: { dailyLimit: 500, globalDailyLimit: 500 },
      maxRequests: 600,
      maxProviderCalls: 40,
    });
    expect(codes(result)).toContain("cap_exceeds_provider_budget");
  });

  it("缺授权测试指纹/单价/预算批准 → BLOCKED", () => {
    const missingFingerprint = checkAuthorization({ ...baseEnv, P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: "" });
    expect(codes(missingFingerprint)).toContain("authorized_fingerprint");
    const missingPrice = checkAuthorization({ ...baseEnv, P2G_EVAL_PRICE_OUT_PER_MTOK: "" });
    expect(codes(missingPrice)).toContain("price_out");
    const missingBudget = checkAuthorization({ ...baseEnv, P2G_EVAL_BUDGET_APPROVED: "" });
    expect(codes(missingBudget)).toContain("budget_approved");
    const missingCalls = checkAuthorization({ ...baseEnv, P2G_EVAL_MAX_PROVIDER_CALLS: "0" });
    expect(codes(missingCalls)).toContain("max_provider_calls");
    const missingExpect = checkAuthorization({ ...baseEnv, P2G_EXPECT_HEAD: "" });
    expect(codes(missingExpect)).toContain("expect_missing");
  });
});

describe("R5 规模与硬上限", () => {
  it("规划数超过服务端日额度必须拒绝（不能只截断题目列表）", () => {
    const result = checkCapacity({ planned: 411, agent: { dailyLimit: 20, globalDailyLimit: 100 }, maxRequests: 600 });
    expect(codes(result)).toEqual(expect.arrayContaining(["cap_exceeds_user_daily", "cap_exceeds_global_daily"]));
  });

  it("规划数超过 P2G_EVAL_MAX_REQUESTS 必须拒绝", () => {
    const result = checkCapacity({ planned: 120, agent: { dailyLimit: 500, globalDailyLimit: 500 }, maxRequests: 60 });
    expect(codes(result)).toContain("cap_exceeds_plan");
  });

  it("在额度内通过", () => {
    expect(checkCapacity({ planned: 60, agent: { dailyLimit: 100, globalDailyLimit: 500 }, maxRequests: 60 }).ok).toBe(true);
  });
});

describe("R5 题集加载", () => {
  it("五个题集都能加载，数量与冻结口径一致", () => {
    const loaded = loadGroups({ groups: ["core", "regression", "unseen", "defect", "negative"] });
    expect(loaded.errors).toEqual([]);
    const byGroup = loaded.rows.reduce((acc, row) => {
      acc[row.group] = (acc[row.group] ?? 0) + 1;
      return acc;
    }, {});
    expect(byGroup).toEqual({ core: 40, regression: 12, unseen: 56, defect: 9, negative: 20 });
  });

  it("未知题集直接报错，不静默跳过", () => {
    const loaded = loadGroups({ groups: ["nope"] });
    expect(loaded.ok).toBe(false);
    expect(loaded.errors[0].code).toBe("unknown_group");
  });
});
