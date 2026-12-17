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
it.skipIf(process.env.LEMO_LIVE_REVIEWS !== "yes")(
  "公开玩家来源、追问和切换版本",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;

    for (const content of [
      "万代MG自由高达2.0玩家实际拼起来怎么样？有哪些坑？说说各平台的体验和依据。",
      "刚才说的大力金刚指是啥？那这盒适合第一次素组吗？",
      "对比一下这盒和万代MG强袭自由高达普通版，主要想知道玩家对组合度的评价。不要把不同版本混在一起。",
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
      const source = used.find((c) => c.sourceId === "kits/bandai002316367");
      expect(source?.excerpt).toContain("贴吧");
      if (content.startsWith("万代")) {
        expect(answer).toMatch(/贴吧/);
        expect(answer).toMatch(/J4/i);
        const links = await linkReviews(used);
        expect(
          links.find((c) => c.sourceId === source?.sourceId)?.reviewLinks
            ?.length,
        ).toBeGreaterThanOrEqual(2);
      }
      if (content.startsWith("刚才")) expect(answer).toMatch(/紧|力气|用力/);
      if (content.startsWith("对比")) {
        const other = used.find((c) => c.sourceId === "kits/bandai002000728");
        expect(other).toBeTruthy();
        expect(other?.excerpt).not.toContain("J4断桩修复教程");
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
