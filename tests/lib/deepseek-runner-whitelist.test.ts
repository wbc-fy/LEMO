// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  APPROVED_PROVIDER_HOSTS,
  APPROVED_TEST_PROVIDERS,
  REAL_PROVIDER_HOSTS,
  checkAuthorization,
} from "../../scripts/p2g-eval-runner.mjs";

/**
 * 评测运行器供应商白名单（2026-12-15 DeepSeek 迁移）。
 *
 * 目的：迁移后运行器必须承认 deepseek，但仍然**逐个白名单**、未知供应商/主机 fail-closed。
 * 这些常量是"能不能发起真实调用"的闸门之一，改动必须由测试锁定。
 */

describe("运行器供应商白名单（迁移后）", () => {
  it("已审查供应商包含 zhipu 与 deepseek，且不含其它", () => {
    expect([...APPROVED_TEST_PROVIDERS].sort()).toEqual(["deepseek", "zhipu"]);
  });

  it("真实供应商主机含 api.deepseek.com 与智谱，drill 黑名单同样承认两家", () => {
    expect(APPROVED_PROVIDER_HOSTS).toContain("api.deepseek.com");
    expect(APPROVED_PROVIDER_HOSTS).toContain("open.bigmodel.cn");
    expect(REAL_PROVIDER_HOSTS).toContain("api.deepseek.com");
  });

  it("未知供应商仍然被拒（不接受任意字符串）", () => {
    const result = checkAuthorization({
      P2G_EVAL_APPROVED: "1",
      P2G_EVAL_KEY_SCOPE: "test",
      P2G_EVAL_PROVIDER: "openai",
      P2G_EVAL_ACK_DOCS_EGRESS: "1",
      LEMO_AI_API_KEY: "sk-0123456789abcdef0123",
      P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: "0123456789ab",
    });
    expect(result.ok).toBe(false);
    expect(result.blockers.map((b: { code: string }) => b.code)).toContain("provider");
  });

  it("供应商主机白名单是精确匹配（不做后缀/包含判断）", () => {
    /* 精确 `includes`：与运行器 265 行同一条件；用于证明不会因"包含 deepseek"而误放行伪造域名。 */
    const approved = (host: string) => APPROVED_PROVIDER_HOSTS.includes(host);
    expect(approved("api.deepseek.com")).toBe(true);
    expect(approved("open.bigmodel.cn")).toBe(true);
    expect(approved("api.deepseek.com.evil.example")).toBe(false);
    expect(approved("deepseek.com")).toBe(false);
    expect(approved("evil.example.com")).toBe(false);
  });
});
