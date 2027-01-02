import { plannedProvider } from "@/lib/knowledge/catalog-planner";
import { catalogTools, CATALOG_PROMPT } from "@/lib/knowledge/catalog-tools";
import { describe, expect, it } from "vitest";

import { buildContextMessages } from "@/lib/agent/context";
import { KAOMOJI_LIST } from "@/lib/agent/kaomoji";
import { SYSTEM_PROMPT, XIAOLE_VOICE } from "@/lib/agent/prompts";
import { createReplyStyler } from "../../services/ai/style";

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
  it("聊天风格由原则引导，不嵌入用户问答脚本", () => {
    expect(XIAOLE_VOICE).toContain("女性模友");
    expect(XIAOLE_VOICE).not.toMatch(/玩家说“|玩家问“|小乐答|用户说，/);
    // 闲聊不再允许只回两三个字；选购默认三句以内。
    expect(XIAOLE_VOICE).toContain("别只回");
    expect(XIAOLE_VOICE).toContain("2-4 句");
    expect(SYSTEM_PROMPT).toContain("选购建议默认三句以内");
    expect(SYSTEM_PROMPT).toContain("不逐项列缺口");
  });

  it("去 AI 味：不播报证据链、不用选择题收尾、不堆金句", () => {
    // 数据库口吻的词不能出现在回答里（判断可以，说出口不行）。
    expect(XIAOLE_VOICE).toContain("不要提“图库”");
    expect(XIAOLE_VOICE).toContain("选择题");
    expect(XIAOLE_VOICE).toContain("对仗");
    expect(XIAOLE_VOICE).toContain("半截话");
    // 查档同样不能用证据链口吻。
    expect(SYSTEM_PROMPT).toContain("不要转述证据");
    expect(SYSTEM_PROMPT).toContain("像自己看过一样讲感受");
  });

  it("提示词不再展示整排可模仿的颜文字", () => {
    for (const face of KAOMOJI_LIST) expect(SYSTEM_PROMPT).not.toContain(face);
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
  it("公开资料只能依照本轮证据，禁止承诺写入", () => {
    expect(SYSTEM_PROMPT).not.toContain("查询站内真实模型");
    expect(SYSTEM_PROMPT).not.toContain("协助用户管理制作计划和展柜");
    expect(SYSTEM_PROMPT).toContain("站内事实只能使用本轮提供的公开检索证据");
    expect(SYSTEM_PROMPT).toContain("不能替用户保存计划");
  });

  it("颜文字想说就用、可换款，教程支持编号，保留 emoji 限制", () => {
    expect(SYSTEM_PROMPT).toContain("想说就用");
    expect(SYSTEM_PROMPT).toContain("一条消息最多一个");
    expect(SYSTEM_PROMPT).toContain("允许分段、编号和列表");
    expect(SYSTEM_PROMPT).toContain("全文不能出现任何 emoji");
  });
});

it("直接闲聊与检索总结共用角色口吻，编号和分段保留到正文", async () => {
  const signal = new AbortController().signal;
  const session = catalogTools(signal);
  const reply = "先分两步。\n\n1. 看位置\n2. 试摆";
  expect(SYSTEM_PROMPT).toContain(XIAOLE_VOICE);
  expect(CATALOG_PROMPT).not.toContain("180字以内");
  const provider = plannedProvider({
    async *complete(request) {
      expect(request.messages[0].content).toContain(XIAOLE_VOICE);
      expect(request.messages[0].content).toContain("reply 不限于短答");
      yield { kind: "text", text: JSON.stringify({ action: "chat", reply }) };
    },
  }, session);
  let body = "";
  for await (const event of provider.complete({
    messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: "摆柜怎么安排？" }],
    tools: session.tools,
  }, signal)) {
    if (event.kind === "text") body += event.text;
  }
  expect(body).toBe(reply);
});
