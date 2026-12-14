import { describe, expect, it } from "vitest";

import {
  DEFAULT_GRAY_PERCENT,
  evaluateKnowledgeGray,
  grayBucket,
  resolveKnowledgeGrayConfig,
  type KnowledgeGrayConfig,
} from "../../src/lib/knowledge/gray";

/**
 * 按账号灰度（2026-12-14 生产整改）：
 * - 稳定哈希 sha256(salt:uid) % 100，同 uid 多请求必须同 cohort；
 * - 0% / 100% / 50% 三档行为固定；allowlist 优先；
 * - 只影响 answer；shadow/off 与未登录边界明确。
 */

const SALT = "test-gray-salt";
const uids = Array.from({ length: 1000 }, (_, i) => `user${String(i).padStart(6, "0")}`);

function config(patch: Partial<KnowledgeGrayConfig> = {}): KnowledgeGrayConfig {
  return {
    percent: 100,
    allowlist: [],
    salt: SALT,
    saltConfigured: true,
    ...patch,
  };
}

function evaluate(uid: string, mode: "off" | "shadow" | "answer", cfg = config()) {
  return evaluateKnowledgeGray({ mode, uid, config: cfg });
}

describe("灰度配置解析", () => {
  it("未设置/空值默认 100%（启用 answer 的既有行为不变）", () => {
    expect(resolveKnowledgeGrayConfig({}).percent).toBe(DEFAULT_GRAY_PERCENT);
    expect(resolveKnowledgeGrayConfig({ LEMO_KNOWLEDGE_GRAY_PERCENT: "" }).percent).toBe(100);
  });

  it("非法百分比 fail-closed 为 0，越界夹紧到 0–100", () => {
    expect(resolveKnowledgeGrayConfig({ LEMO_KNOWLEDGE_GRAY_PERCENT: "abc" }).percent).toBe(0);
    expect(resolveKnowledgeGrayConfig({ LEMO_KNOWLEDGE_GRAY_PERCENT: "-5" }).percent).toBe(0);
    expect(resolveKnowledgeGrayConfig({ LEMO_KNOWLEDGE_GRAY_PERCENT: "150" }).percent).toBe(100);
    expect(resolveKnowledgeGrayConfig({ LEMO_KNOWLEDGE_GRAY_PERCENT: "50.9" }).percent).toBe(50);
  });

  it("allowlist 支持逗号/分号/空白分隔并去重，过滤非法 token", () => {
    const parsed = resolveKnowledgeGrayConfig({
      LEMO_KNOWLEDGE_GRAY_ALLOWLIST: "uidA, uidB;uidA uidC   <bad>",
    });
    expect(parsed.allowlist).toEqual(["uidA", "uidB", "uidC"]);
    expect(parsed.saltConfigured).toBe(false);
    expect(resolveKnowledgeGrayConfig({ LEMO_KNOWLEDGE_GRAY_SALT: "  s1  " }).salt).toBe("s1");
  });
});

describe("稳定哈希", () => {
  it("同 salt+uid 永远同桶，且桶号在 0–99", () => {
    for (const uid of uids.slice(0, 50)) {
      const first = grayBucket(SALT, uid);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(first).toBeLessThan(100);
      for (let i = 0; i < 5; i += 1) expect(grayBucket(SALT, uid)).toBe(first);
    }
  });

  it("不同 uid 的 50% 分流接近一半（不是全 0/全 100）", () => {
    const hits = uids.filter((uid) => grayBucket(SALT, uid) < 50).length;
    expect(hits).toBeGreaterThan(400);
    expect(hits).toBeLessThan(600);
  });

  it("换盐会改变 cohort（部署后不要随意改盐）", () => {
    const changed = uids.filter((uid) => (grayBucket(SALT, uid) < 50) !== (grayBucket("another", uid) < 50));
    expect(changed.length).toBeGreaterThan(100);
  });
});

describe("灰度决策", () => {
  it("0%：除 allowlist 外全部 deny", () => {
    for (const uid of uids.slice(0, 20)) {
      expect(evaluate(uid, "answer", config({ percent: 0 }))).toEqual({
        inGray: false,
        denied: true,
        cohort: "denied",
      });
    }
  });

  it("100%：全部放行", () => {
    for (const uid of uids.slice(0, 20)) {
      expect(evaluate(uid, "answer", config({ percent: 100 }))).toMatchObject({
        inGray: true,
        denied: false,
        cohort: "percent",
      });
    }
  });

  it("50%：同一 uid 多请求结果完全一致", () => {
    const cfg = config({ percent: 50 });
    const inside = uids.find((uid) => grayBucket(SALT, uid) < 50);
    const outside = uids.find((uid) => grayBucket(SALT, uid) >= 50);
    expect(inside && outside).toBeTruthy();
    for (let i = 0; i < 20; i += 1) {
      expect(evaluate(inside!, "answer", cfg)).toMatchObject({ inGray: true, denied: false });
      expect(evaluate(outside!, "answer", cfg)).toMatchObject({ inGray: false, denied: true });
    }
  });

  it("allowlist 优先于百分比（0% 也能放行指定账号）", () => {
    const uid = uids[0];
    const decision = evaluate(uid, "answer", config({ percent: 0, allowlist: [uid] }));
    expect(decision).toEqual({ inGray: true, denied: false, cohort: "allowlist" });
  });

  it("只影响 answer：shadow/off 始终 not_applicable", () => {
    for (const mode of ["off", "shadow"] as const) {
      expect(evaluate(uids[0], mode, config({ percent: 0 }))).toEqual({
        inGray: true,
        denied: false,
        cohort: "not_applicable",
      });
    }
  });

  it("未登录（uid 为空）一律 deny，即使 100% 或 allowlist 含空串", () => {
    for (const cfg of [config({ percent: 100 }), config({ percent: 100, allowlist: [""] })]) {
      expect(evaluate("", "answer", cfg)).toEqual({
        inGray: false,
        denied: true,
        cohort: "unauthenticated",
      });
      expect(evaluate("   ", "answer", cfg).denied).toBe(true);
    }
  });
});
