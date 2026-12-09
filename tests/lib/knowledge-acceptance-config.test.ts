import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * R4：冻结验收参数一致性。
 * 任何一项被放宽（并发变大、预算变大、TopK/内部超时变化）都必须让本测试失败，
 * 防止用更宽松配置冒充正式验收。
 */
const frozen = readFileSync("services/knowledge/knowledge/frozen.py", "utf8");
const knowledgeConfig = readFileSync("src/lib/knowledge/config.ts", "utf8");
const chatRoute = readFileSync("src/app/api/agent/chat/route.ts", "utf8");

function pyNumber(key: string): number {
  const match = new RegExp(`"${key}": ([0-9.]+),`).exec(frozen);
  if (!match) throw new Error(`frozen.py 缺少 ${key}`);
  return Number(match[1]);
}

describe("R4 冻结验收参数", () => {
  it("Python 冻结参数：Hybrid v4 / 800ms / TopK5 / worker1 / queue2", () => {
    expect(/RETRIEVAL_CONFIG_VERSION = "v4"/.test(frozen)).toBe(true);
    expect(/engine_default": "hybrid"/.test(frozen)).toBe(true);
    expect(pyNumber("top_k_default")).toBe(5);
    expect(pyNumber("retrieval_timeout_ms")).toBe(800);
    expect(pyNumber("embed_workers")).toBe(1);
    expect(pyNumber("embed_queue")).toBe(2);
    expect(pyNumber("evidence_tokens_total")).toBe(1500);
    expect(pyNumber("excerpt_tokens")).toBe(250);
  });

  it("Next 知识客户端：总预算 1500ms、TopK5、全局并发2/单人1", () => {
    expect(/DEFAULT_TIMEOUT_MS = 1500/.test(knowledgeConfig)).toBe(true);
    expect(/DEFAULT_TOP_K = 5/.test(knowledgeConfig)).toBe(true);
    expect(/LEMO_AI_MAX_CONCURRENT \?\? 2/.test(chatRoute)).toBe(true);
    expect(/perUser\.get\(uid\) \?\? 0\) >= 1/.test(chatRoute)).toBe(true);
  });
});
