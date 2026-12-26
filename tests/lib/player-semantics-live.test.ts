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
it.skipIf(process.env.LEMO_LIVE_SEMANTICS !== "yes")(
  "真实多轮领域词、工艺与排除",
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
      "站内想找一款金灿灿的机甲，最好有骑士范，比较两款给个建议。",
      "改成金色就行，不要电镀，别把金属感当成金属漆，给我看两款。",
      "换成军武风厚甲机甲，想要独眼，帮我挑两款对比。",
      "这两款有肉松或者掉件的实证吗？我要站尸，别把照片当实测。",
    ]) {
      const signal = AbortSignal.timeout(90000);
      const session = catalogTools(signal, prior);
      messages.push({ role: "user", content });
      let answer = "";
      const tools: string[] = [];
      for await (const e of runAgent({
        messages,
        signal,
        provider: plannedProvider(deepseekProvider, session),
        publicTools: session.tools,
      })) {
        if (e.type === "text_delta") answer += e.text;
        if (e.type === "tool_result") {
          tools.push(e.name);
          expect(e.result).not.toMatchObject({ error: expect.any(String) });
        }
        if (e.type === "tool_result")
          console.log(e.name, JSON.stringify(e.result).slice(0, 125));
        if (e.type === "usage") console.log(e.input, e.output);
      }
      console.log(
        content,
        answer,
        session.citations.map((c) => c.title),
      );
      expect(session.citations.length).toBeGreaterThanOrEqual(2);
      expect(tools).toContain(
        content.startsWith("这两款") ? "search_models" : "search_appearance",
      );
      expect(tools).toContain("compare_models");
      if (content.startsWith("站内")) expect(answer).toMatch(/金/);
      if (content.startsWith("改成")) {
        expect(answer).toMatch(/电镀/);
        expect(session.pick).toBe("");
        expect(session.excluded.has("电镀")).toBe(true);
        expect(session.excluded.has("金属漆")).toBe(false);
      }
      if (content.startsWith("换成")) expect(answer).toMatch(/独眼/);
      if (content.startsWith("这两款"))
        expect(answer).toMatch(/关节|松垮|松动|支撑/);
      expect(answer).not.toMatch(/社保/);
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
