// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  APPROVED_TEST_PROVIDERS,
  REAL_PROVIDER_HOSTS,
  checkAuthorization,
  checkCapacity,
  checkLocalTarget,
  loadGroups,
  verifyConditions,
} from "../../scripts/p2g-eval-runner.mjs";

const baseEnv = {
  P2G_EVAL_APPROVED: "1",
  P2G_EVAL_KEY_SCOPE: "test",
  P2G_EVAL_PROVIDER: "zhipu",
  P2G_EVAL_ACK_DOCS_EGRESS: "1",
  P2G_EVAL_MAX_REQUESTS: "60",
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

  it("drill 模式必须证明打的是假供应商", () => {
    const real = goodDiagnostics();
    expect(
      codes(verifyConditions({ diagnostics: real, mode: "answer", expect: {}, drill: true })),
    ).toContain("drill_real_provider");
    const fake = goodDiagnostics();
    fake.agent.baseUrlHost = "fake:9999";
    expect(verifyConditions({ diagnostics: fake, mode: "answer", expect: {}, drill: true }).ok).toBe(true);
    expect(REAL_PROVIDER_HOSTS).toContain("open.bigmodel.cn");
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
