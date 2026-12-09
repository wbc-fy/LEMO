import { describe, expect, it } from "vitest";

import { createCitationFilter, findInvalidMarkers } from "../../src/lib/knowledge/citations";
import { buildContextMessages, CHAR_BUDGET } from "../../src/lib/agent/context";

describe("P2-D 流式引用", () => {
  it("合法编号原样输出", () => {
    const filter = createCitationFilter([1, 2, 3]);
    expect(filter.push("见 [S2]。")).toBe("见 [S2]。");
    expect(filter.used()).toEqual([2]);
  });

  it("非法编号在推流前替换，不会先发后删", () => {
    const filter = createCitationFilter([1]);
    expect(filter.push("看 [S9] 吧")).toBe("看 （来源略） 吧");
    expect(filter.used()).toEqual([]);
  });

  it("跨 chunk 的编号被正确拼接", () => {
    const filter = createCitationFilter([1, 2]);
    const first = filter.push("根据 [S");
    expect(first).toBe("根据 "); // 只保留已确定部分
    const second = filter.push("2] 是 9 张");
    expect(first + second).toContain("[S2]");
    expect(filter.used()).toEqual([2]);
  });

  it("被切成三段（[ / S / 1]）也能还原", () => {
    const filter = createCitationFilter([1]);
    const out = filter.push("[") + filter.push("S") + filter.push("1]");
    expect(out).toBe("[S1]");
  });

  it("流结束时吐出未闭合的缓冲，不丢字", () => {
    const filter = createCitationFilter([1]);
    const out = filter.push("前文 [S");
    expect(filter.flush()).toBe("[S");
    expect(out).toBe("前文 ");
  });

  it("非引用方括号照常输出", () => {
    const filter = createCitationFilter([1]);
    expect(filter.push("a [注] b")).toBe("a [注] b");
  });

  it("findInvalidMarkers 能找到残留非法编号", () => {
    expect(findInvalidMarkers("a [S1] b [S9]", [1])).toEqual([9]);
    expect(findInvalidMarkers("a [S1]", [1])).toEqual([]);
  });
});

describe("P2-D 上下文预算", () => {
  it("证据与用户问题优先保留，历史从最旧开始丢", () => {
    const history = Array.from({ length: 6 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: "历".repeat(1500),
    }));
    const evidence = "证".repeat(1000);
    const messages = buildContextMessages(history, "本轮问题", {
      evidencePrompt: evidence,
      appendUser: true,
    });

    const system = messages[0].content;
    const userMessages = messages.filter((message) => message.role === "user");
    expect(userMessages.at(-1)?.content).toBe("本轮问题");
    expect(messages.some((message) => message.content === evidence)).toBe(true);

    const total = messages.reduce((sum, message) => sum + message.content.length, 0);
    // system + 问题 + 证据已占约 1000+，历史只放得下很少几条
    expect(total).toBeLessThanOrEqual(CHAR_BUDGET + system.length + evidence.length + 100);
    expect(total).toBeLessThan(CHAR_BUDGET + 3000);
  });

  it("无证据时不插入空的 system 段，历史照旧", () => {
    const messages = buildContextMessages([{ role: "user", content: "旧问题" }], "新问题");
    expect(messages.filter((message) => message.role === "system")).toHaveLength(1);
    expect(messages.at(-1)?.content).toBe("新问题");
  });

  it("evidencePrompt 存在时作为独立的 system 段追加在最后", () => {
    const messages = buildContextMessages([], "问题", { evidencePrompt: "证据 [S1]" });
    expect(messages.at(-1)).toEqual({ role: "system", content: "证据 [S1]" });
  });

  it("capabilityHint 只挂在 system 提示上", () => {
    const messages = buildContextMessages([], "问题", { capabilityHint: "\n\n提示" });
    expect(messages[0].content).toContain("提示");
    expect(messages.at(-1)?.content).toBe("问题");
  });
});
