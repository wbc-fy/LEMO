import { describe, expect, it } from "vitest";

import { createCitationFilter, findInvalidMarkers } from "../../services/ai/knowledge/citations";
import { createReplyStyler } from "../../src/lib/agent/style";
import { buildAnswerContext, buildContextMessages, CHAR_BUDGET } from "../../src/lib/agent/context";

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
    expect(findInvalidMarkers("a [S1234567] b [[S8]]", [1])).toEqual([1234567, 8]);
  });

  it("超过 6 位数字的编号仍是非法引用，必须替换", () => {
    const filter = createCitationFilter([1]);
    expect(filter.push("看 [S1234567] 吧")).toBe("看 （来源略） 吧");
    // 前导零变体不是服务端注入的规范编号
    expect(filter.push("[S01]")).toBe("（来源略）");
    expect(filter.push("[S0000001]")).toBe("（来源略）");
  });

  it("嵌套方括号中的非法编号同样过滤，普通方括号保留", () => {
    const filter = createCitationFilter([1]);
    expect(filter.push("[[S9]] 与 [S1]，[注]、[123]、[S[1]] 保留")).toBe(
      "[（来源略）] 与 [S1]，[注]、[123]、[S[1]] 保留",
    );
  });

  it("跨 chunk 的超长非法编号也能拼接后替换", () => {
    const filter = createCitationFilter([1]);
    const out = filter.push("看 [S123") + filter.push("4567] 吧") + filter.flush();
    expect(out).toBe("看 （来源略） 吧");
  });

  it("无证据时合法集合为空：任何编号都替换", () => {
    const filter = createCitationFilter([]);
    expect(filter.push("[S1] 和 [S2]")).toBe("（来源略） 和 （来源略）");
    expect(filter.used()).toEqual([]);
  });

  it("超长候选不会无限缓冲：立即替换并吞掉后续片段", () => {
    const filter = createCitationFilter([1]);
    const first = filter.push("[S" + "9".repeat(60));
    expect(first).toBe("（来源略）");
    expect(filter.push("123]后续正文")).toBe("后续正文");
    expect(filter.flush()).toBe("");
  });

  it("超长未闭合引用后接普通正文：只吞候选自身，不丢后续文本", () => {
    const filter = createCitationFilter([1]);
    expect(filter.push("[S" + "1".repeat(60))).toBe("（来源略）");
    expect(filter.push("后续正文 [S1] 继续")).toBe("后续正文 [S1] 继续");
    expect(filter.used()).toEqual([1]);
    expect(filter.flush()).toBe("");

    const closed = createCitationFilter([1]);
    expect(closed.push("[S" + "2".repeat(60) + "]正文")).toBe("（来源略）正文");
  });

  it("任意 chunk 切分下输出一致（合法/非法/嵌套/普通括号/长数字/未闭合）", () => {
    const source = "前 [S1] 中 [S9] 后 [S1234567] 尾 [注] [[S2]] 末 [S";
    const baselineFilter = createCitationFilter([1, 2]);
    const baseline = baselineFilter.push(source) + baselineFilter.flush();

    for (let split = 0; split <= source.length; split += 1) {
      const filter = createCitationFilter([1, 2]);
      const output =
        filter.push(source.slice(0, split)) + filter.push(source.slice(split)) + filter.flush();
      expect(output).toBe(baseline);
    }

    const charFilter = createCitationFilter([1, 2]);
    let charOutput = "";
    for (const ch of source) charOutput += charFilter.push(ch);
    charOutput += charFilter.flush();
    expect(charOutput).toBe(baseline);
    expect(baseline).toContain("[S1]");
    expect(baseline).toContain("[S2]");
    expect(baseline).toContain("[注]");
    expect(baseline).not.toContain("[S9]");
    expect(baseline).not.toContain("[S1234567]");
    expect(baseline).toContain("（来源略）");
  });

  it("实际 reply styler 清洗后新形成的非法编号仍被最终过滤", () => {
    const styler = createReplyStyler();
    const filter = createCitationFilter([1]);
    const first = filter.push(styler.push("答案 [S(・ω・)9] 与 [S😊9]"));
    const tail = filter.push(styler.finish(true)) + filter.flush();
    const output = first + tail;
    expect(output).not.toContain("[S9]");
    expect(output).toContain("（来源略）");
  });
});

describe("P2-D 上下文预算", () => {
  const evidenceItems = [{ marker: "[S1]", section: "图片数量", excerpt: "单帖最多 9 张图。" }];
  const render = (items: typeof evidenceItems) =>
    items.length === 0 ? "" : `证据段\n${items.map((i) => `${i.marker} 《${i.section}》：${i.excerpt}`).join("\n")}`;

  it("off/shadow 兼容路径：与合并前一致（预算只算历史+问题，system 不占预算）", () => {
    const history = Array.from({ length: 4 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: "历".repeat(2000),
    }));
    const messages = buildContextMessages(history, "本轮问题", { appendUser: true });
    expect(messages[0].role).toBe("system");
    expect(messages.at(-1)).toEqual({ role: "user", content: "本轮问题" });
    // 若 system 参与预算，2000×4 早就超了；兼容路径应保留到 8000 字符内尽可能多的历史
    const historyChars = messages.slice(1, -1).reduce((sum, m) => sum + m.content.length, 0);
    expect(historyChars).toBeLessThanOrEqual(CHAR_BUDGET);
    expect(historyChars).toBeGreaterThan(0);
  });

  it("answer 统一预算：总字符 ≤ 8000，且本轮问题一定保留", () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: "历".repeat(1500),
    }));
    const built = buildAnswerContext(history, "本轮问题必须保留", {
      appendUser: true,
      capabilityHint: "\n\n提示",
      evidence: evidenceItems,
      renderEvidence: render,
    });
    expect(built.totalChars).toBeLessThanOrEqual(CHAR_BUDGET);
    expect(built.messages.some((m) => m.role === "user" && m.content === "本轮问题必须保留")).toBe(true);
  });

  it("历史不足时先丢旧历史，再缩减证据；编号白名单与最终注入一致", () => {
    const many = Array.from({ length: 8 }, (_, index) => ({
      marker: `[S${index + 1}]`,
      section: "段落",
      excerpt: "证".repeat(900),
    }));
    const history = [
      { role: "user", content: "旧".repeat(2000) },
      { role: "assistant", content: "答".repeat(2000) },
    ];
    const built = buildAnswerContext(history, "问题", {
      appendUser: true,
      evidence: many,
      renderEvidence: render,
    });
    expect(built.totalChars).toBeLessThanOrEqual(CHAR_BUDGET);
    expect(built.droppedEvidence).toBeGreaterThan(0);
    const injected = built.messages.filter((m) => m.content.includes("证据段")).map((m) => m.content).join("");
    for (const marker of built.evidenceMarkers) {
      expect(injected).toContain(marker);
    }
    // 被丢弃的编号不得出现在白名单里
    const maxKept = built.evidenceMarkers.length;
    expect(built.evidenceMarkers).toEqual(many.slice(0, maxKept).map((item) => item.marker));
  });

  it("无证据时不插入空的 system 段", () => {
    const built = buildAnswerContext([], "问题", {
      appendUser: true,
      evidence: [],
      renderEvidence: render,
    });
    expect(built.messages.filter((m) => m.role === "system")).toHaveLength(1);
    expect(built.evidenceMarkers).toEqual([]);
  });

  it("证据段作为独立 system 段追加在最后", () => {
    const built = buildAnswerContext([], "问题", {
      appendUser: true,
      evidence: evidenceItems,
      renderEvidence: render,
    });
    expect(built.messages.at(-1)?.role).toBe("system");
    expect(built.messages.at(-1)?.content).toContain("[S1]");
  });

  it("capabilityHint 只挂在 system 提示上", () => {
    const built = buildAnswerContext([], "问题", {
      appendUser: true,
      capabilityHint: "\n\n能力提示",
      evidence: [],
      renderEvidence: render,
    });
    expect(built.messages[0].content).toContain("能力提示");
    expect(built.messages.at(-1)?.content).toBe("问题");
  });
});
