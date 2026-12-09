import { describe, expect, it } from "vitest";

import { isKnowledgeActive, parseKnowledgeUrl, resolveKnowledgeConfig } from "../../src/lib/knowledge/config";

const base = {
  LEMO_KNOWLEDGE_ENABLED: "false",
  LEMO_KNOWLEDGE_MODE: "off",
  LEMO_KNOWLEDGE_URL: "http://127.0.0.1:8091",
  LEMO_KNOWLEDGE_TIMEOUT_MS: "1500",
  LEMO_KNOWLEDGE_TOP_K: "5",
} satisfies Record<string, string>;

describe("knowledge config", () => {
  it("默认关闭：未显式启用时为 off，且不解析出可调用地址", () => {
    const config = resolveKnowledgeConfig({ ...base });
    expect(config.enabled).toBe(false);
    expect(config.mode).toBe("off");
    expect(config.baseUrl).toBeNull();
    expect(isKnowledgeActive(config)).toBe(false);
  });

  it("启用但 mode=off 仍不激活", () => {
    const config = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_ENABLED: "true", LEMO_KNOWLEDGE_MODE: "off" });
    expect(config.enabled).toBe(false);
    expect(config.mode).toBe("off");
  });

  it("未知模式一律降级为 off（fail closed）", () => {
    const config = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_ENABLED: "true", LEMO_KNOWLEDGE_MODE: "answer!" });
    expect(config.mode).toBe("off");
    expect(isKnowledgeActive(config)).toBe(false);
  });

  it("地址缺失或非法 → off", () => {
    for (const url of ["", "   ", "not-a-url", "ftp://127.0.0.1:8091", "http://user:pass@127.0.0.1:8091"]) {
      const config = resolveKnowledgeConfig({
        ...base,
        LEMO_KNOWLEDGE_ENABLED: "true",
        LEMO_KNOWLEDGE_MODE: "answer",
        LEMO_KNOWLEDGE_URL: url,
      });
      expect(config.mode, url).toBe("off");
      expect(config.baseUrl, url).toBeNull();
    }
  });

  it("启用后的 shadow / answer 生效，并规范化地址", () => {
    for (const mode of ["shadow", "answer"] as const) {
      const config = resolveKnowledgeConfig({
        ...base,
        LEMO_KNOWLEDGE_ENABLED: "true",
        LEMO_KNOWLEDGE_MODE: mode,
        LEMO_KNOWLEDGE_URL: "http://127.0.0.1:8091///",
      });
      expect(config.mode).toBe(mode);
      expect(config.baseUrl).toBe("http://127.0.0.1:8091");
      expect(isKnowledgeActive(config)).toBe(true);
    }
  });

  it("超时与 TopK 被夹紧到安全区间", () => {
    const low = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_TIMEOUT_MS: "1", LEMO_KNOWLEDGE_TOP_K: "0" });
    expect(low.timeoutMs).toBe(200);
    expect(low.topK).toBe(1);

    const high = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_TIMEOUT_MS: "999999", LEMO_KNOWLEDGE_TOP_K: "999" });
    expect(high.timeoutMs).toBe(10_000);
    expect(high.topK).toBe(10);

    const garbage = resolveKnowledgeConfig({ ...base, LEMO_KNOWLEDGE_TIMEOUT_MS: "abc", LEMO_KNOWLEDGE_TOP_K: "x" });
    expect(garbage.timeoutMs).toBe(1500);
    expect(garbage.topK).toBe(5);
  });

  it("证据预算固定 1500 token", () => {
    expect(resolveKnowledgeConfig(base).maxEvidenceTokens).toBe(1500);
  });

  it("parseKnowledgeUrl 拒绝凭据、非 http(s) 与相对地址", () => {
    expect(parseKnowledgeUrl("http://127.0.0.1:8091")).toBe("http://127.0.0.1:8091");
    expect(parseKnowledgeUrl("https://kb.internal/base/")).toBe("https://kb.internal/base");
    expect(parseKnowledgeUrl("http://u:p@host:1")).toBeNull();
    expect(parseKnowledgeUrl("ftp://host")).toBeNull();
    expect(parseKnowledgeUrl("/relative")).toBeNull();
    expect(parseKnowledgeUrl(undefined)).toBeNull();
  });
});
