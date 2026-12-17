import { it, expect } from "vitest";
import { visualCatalog } from "../../src/lib/knowledge/visual-index";
import { textVector } from "../../src/lib/knowledge/clip";
import {
  catalogTools,
  CATALOG_PROMPT,
} from "../../src/lib/knowledge/catalog-tools";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { deepseekProvider } from "../../src/lib/agent/providers/deepseek";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { ChatMessage } from "../../src/lib/agent/providers/types";
it.skipIf(process.env.LEMO_LIVE_VISUAL !== "yes")(
  "真实多轮外观与玩家称谓",
  async () => {
    const { kits } = await visualCatalog();
    console.log(
      "真实快照",
      kits.size,
      [...kits.values()].filter((k) => k.views?.length).length,
    );
    expect(
      [...kits.values()].filter((k) => k.views?.length).length,
    ).toBeGreaterThan(0);
    expect(
      await textVector([["军武风"], ["独眼"]], AbortSignal.timeout(2500)),
    ).toBeDefined();
    const messages: ChatMessage[] = [
      { role: "system", content: "你是乐模助手小乐。" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;
    for (const content of [
      "从站内机娘里推荐一款黑金配色、长发、气质偏御姐的，跟备选比一下。",
      "改成紫色长发、双马尾，其他条件可以放宽，换一款。",
      "改看机甲，想要军武风的渣古，帮我比较两款MG，选一个。",
      "MG 1/100 MS-06R-1 Breniss Ox's Zaku II 跟 MG 1/100 MS-06F-2 Zaku II F2 (Neuen Bitter Use) 比一下。",
      "这两款如果预算只有2000日元，怎么选？两款都要说。",
    ]) {
      const signal = AbortSignal.timeout(90000);
      const session = catalogTools(signal, prior);
      messages.push({ role: "user", content });
      let answer = "";
      for await (const e of runAgent({
        messages,
        signal,
        provider: plannedProvider(deepseekProvider, session),
        publicTools: session.tools,
      })) {
        if (e.type === "text_delta") answer += e.text;
        if (e.type === "tool_result")
          console.log(e.name, JSON.stringify(e.result).slice(0, 125));
        if (e.type === "usage") console.log(e.input, e.output);
      }
      console.log(
        content,
        answer,
        session.citations.map((c) => c.title),
      );
      expect(session.citations.length).toBeGreaterThan(0);
      if (content.startsWith("改成紫色")) {
        expect(
          session.citations.some(
            (c) =>
              answer.includes("[" + c.marker + "]") &&
              /紫发|紫色头发|紫色长发|purple hair/i.test(c.excerpt),
          ),
        ).toBe(true);
      }
      if (content.startsWith("这两款") || content.startsWith("MG ")) {
        expect(session.citations.map((c) => c.title).join(" ")).toMatch(
          /MS-06F-2/,
        );
        expect(session.citations.map((c) => c.title).join(" ")).toMatch(
          /MS-06R-1/,
        );
      }
      if (content.startsWith("这两款")) expect(session.budgetJpy).toBe(2000);
      expect(answer).toMatch(/\[S\d+\]/);
      prior = {
        content: answer,
        citations: session.citations
          .filter((c) => answer.includes("[" + c.marker + "]"))
          .map((c) => ({
            ...c,
            section: c.marker === session.pick ? "小乐推荐" : c.section,
          })),
      };
      messages.push({ role: "assistant", content: answer });
    }
  },
  380000,
);
