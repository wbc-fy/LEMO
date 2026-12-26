import { linkReviews } from "../../src/lib/knowledge/web-reviews";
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
it.skipIf(process.env.LEMO_LIVE_ENRICHMENT !== "yes")(
  "多图与真实玩家标题分开核对",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;

    for (const content of [
      "摩动核 BV-XH01 迅勇级 玉衡宫 廉贞星君 项羽，这盒玩家说组合度怎么样？要有原文出处。",
      "这盒是哪里紧？能确定是膝盖还是腰部吗？",
      "换成万代 MGSD 巴巴托斯高达，玩家评价和刚才的项羽有何不同？分开说。",
      "换成万代 MG 1/100 德天使高达。站内有明确的组合度评价吗？不要拿开箱当好评。",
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
      const used = session.citations.filter((c) =>
        answer.includes("[" + c.marker + "]"),
      );
      const links = await linkReviews(used);
      const has = (code: string) =>
        links.some((c) =>
          c.reviewLinks?.some((l) => l.endsWith("/" + code + "/")),
        );
      if (content.startsWith("摩动核") || content.startsWith("这盒")) {
        expect(has("BV1a5d2BRECP")).toBe(true);
        if (content.startsWith("摩动核")) expect(answer).toMatch(/紧/);
        else expect(answer).toMatch(/无法|没|不确定|不清楚|不能|不明|未知/);
      } else if (content.includes("巴巴托斯")) {
        expect(has("BV1QDa26iEZC")).toBe(true);
        expect(has("BV1a5d2BRECP")).toBe(true);
        expect(answer).toMatch(/软/);
      } else {
        expect(has("BV1m44y1Y7hf")).toBe(true);
        expect(answer).toMatch(/无法|没|不确定|不清楚|不能|不明|未知/);
      }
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
