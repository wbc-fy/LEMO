import { it, expect } from "vitest";
import {
  catalogTools,
  CATALOG_PROMPT,
} from "../../src/lib/knowledge/catalog-tools";
import { SYSTEM_PROMPT } from "../../src/lib/agent/prompts";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { deepseekProvider } from "../../src/lib/agent/providers/deepseek";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { ChatMessage } from "../../src/lib/agent/providers/types";

// 仅显式指定真实验收时调用供应商和公开档案，不读写站内账号或历史。
it.skipIf(process.env.LEMO_LIVE_HOBBY !== "yes")(
  "玩家行话、用途、换题材和预算连续追问",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;
    let first: string | undefined;
    for (const content of [
      "刚入坑，狗屋、站尸、大力金刚指各是什么意思？",
      "想入一盒狗屋的鸡娘，白毛控，素组党，主要站尸，别给我编组合度，帮我从站里挑一盒。",
      "这款预算150块够吗？",
      "换成成品，想买个能经常掰姿势的兵人，看重关节，不限价，站里找两个比一下。",
      "先不买了，玩舰模说的水线版和全船版怎么选？",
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
          console.log(e.name, JSON.stringify(e.result).slice(0, 100));
        if (e.type === "usage") console.log(e.input, e.output);
      }
      console.log(
        content,
        answer,
        session.citations.map((c) => c.title),
      );
      expect(answer).toBeTruthy();
      if (content.startsWith("刚入坑")) {
        expect(answer).toContain("寿屋");
        expect(answer).toMatch(/装配|组合|紧|硬压|装不进/);
      }
      if (content.startsWith("想入")) {
        first = session.citations.find(
          (c) => c.marker === session.pick,
        )?.sourceId;
        expect(first).toBeTruthy();
        expect(session.citations.some((c) => c.excerpt.includes("寿屋"))).toBe(
          true,
        );
        expect(answer).toMatch(/\[S\d+\]/);
      }
      if (content.startsWith("这款")) {
        expect(session.citations.map((c) => c.sourceId)).toContain(first);
        expect(session.budgetCny).toBe(150);
        expect(session.budgetJpy).toBeUndefined();
      }
      if (content.startsWith("换成")) {
        expect(
          session.citations.filter((c) => c.excerpt.includes("成品")).length,
        ).toBeGreaterThanOrEqual(2);
        expect(session.budgetCny).toBeUndefined();
      }
      if (content.startsWith("先不买"))
        expect(answer).toMatch(/水面|水下|船底/);
      prior = {
        content: answer,
        citations: session.citations.map((c) => ({
          ...c,
          section: c.marker === session.pick ? "小乐推荐" : c.section,
        })),
      };
      messages.push({ role: "assistant", content: answer });
    }
  },
  400000,
);
