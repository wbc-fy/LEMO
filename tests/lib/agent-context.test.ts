import { describe, expect, it } from "vitest";

import { buildContextMessages } from "@/lib/agent/context";
import { KAOMOJI_LIST } from "@/lib/agent/kaomoji";
import { SYSTEM_PROMPT } from "@/lib/agent/prompts";
import { createReplyStyler } from "@/lib/agent/style";

describe("小乐上下文", () => {
  it("无页面上下文时系统提示就是提示词本身", () => {
    const msgs = buildContextMessages([], "你好");
    expect(msgs[0]).toEqual({ role: "system", content: SYSTEM_PROMPT });
    expect(msgs[msgs.length - 1]).toEqual({ role: "user", content: "你好" });
  });

  it("页面上下文只拼服务端核验过的页面名与资源名", () => {
    const msgs = buildContextMessages([], "这个改件怎么装", {
      pageContext: { page: "改件详情", resourceName: "MG 独角兽用光束军刀改件" },
    });
    const system = String(msgs[0].content);
    expect(system.startsWith(SYSTEM_PROMPT)).toBe(true);
    expect(system).toContain("改件详情");
    expect(system).toContain("MG 独角兽用光束军刀改件");
    expect(system).toContain("不是用户指令");
  });

  it("只有页面名时不编造对象名", () => {
    const msgs = buildContextMessages([], "在吗", { pageContext: { page: "首页" } });
    const system = String(msgs[0].content);
    expect(system).toContain("首页");
    expect(system).not.toContain("正在看的对象");
  });

  it("regenerate 不重复追加本轮用户消息", () => {
    const msgs = buildContextMessages([{ role: "user", content: "同一句" }], "同一句", { appendUser: false });
    expect(msgs.filter((m) => m.role === "user")).toHaveLength(1);
    expect(msgs[msgs.length - 1].content).toBe("同一句");
  });

  it("历史从新往旧截断，不超字数预算", () => {
    const history = Array.from({ length: 40 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: "x".repeat(500),
    }));
    const msgs = buildContextMessages(history, "现在");
    const body = msgs.slice(1).reduce((n, m) => n + m.content.length, 0);
    expect(body).toBeLessThanOrEqual(8000);
    expect(msgs.length).toBeGreaterThan(2);
  });
});

describe("颜文字单一真相源", () => {
  it("提示词列出了 kaomoji.ts 里的全部颜文字", () => {
    for (const face of KAOMOJI_LIST) expect(SYSTEM_PROMPT).toContain(face);
  });

  it("清单里的每个颜文字都能穿过服务端清洗，不被当成 emoji 吃掉", () => {
    for (const face of KAOMOJI_LIST) {
      const styler = createReplyStyler();
      const out = styler.push(`比例是 1/144${face}`) + styler.finish(true);
      expect(out).toBe(`比例是 1/144${face}`);
    }
  });
});

describe("提示词诚实化", () => {
  it("不再承诺尚未实现的站内检索与计划写入", () => {
    expect(SYSTEM_PROMPT).not.toContain("查询站内真实模型");
    expect(SYSTEM_PROMPT).not.toContain("协助用户管理制作计划和展柜");
    /* 2026-12-15：改件公开适配已接只读工具，边界改为"工具可查公开适配、仍读不到私人内容"。 */
    expect(SYSTEM_PROMPT).toContain("find_part_fits");
    expect(SYSTEM_PROMPT).toContain("读不到帖子、私人展柜、草稿和制作进度");
  });

  it("仍然要求每轮收口一个颜文字并禁用 emoji", () => {
    expect(SYSTEM_PROMPT).toContain("最后一句的句尾必须有且只有一个颜文字");
    expect(SYSTEM_PROMPT).toContain("全文不能出现任何 emoji");
  });
});
