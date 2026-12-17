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
it.skipIf(process.env.LEMO_LIVE_FACTS !== "yes")(
  "公开规格、追问和制造商冲突",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;

    for (const content of [
      "站内吞时工作室的拳皇 神乐千鹤，比例、尺寸和材质是什么？给来源。",
      "这款能放进净高28厘米的展示柜吗？",
      "换款，站里 CK-M06 COLLEKAZARO Katsuki Bakugo 制造商可以确认是寿屋吗？",
    ]) {
      const signal = AbortSignal.timeout(60000);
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
      if (content.startsWith("换款")) {
        expect(answer).toMatch(
          /冲突|不一致|复核|核实|不能确认|无法确认|不能确定|待查/,
        );
        expect(session.pick).toBeFalsy();
        expect(used.some((c) => c.sourceId === "kits/auto0c75b566cde")).toBe(
          true,
        );
      } else {
        expect(used.some((c) => c.sourceId === "kits/auto004cadbdf3a")).toBe(
          true,
        );
        expect(answer).toMatch(/29/);
        if (content.startsWith("站内")) {
          expect(answer).toMatch(/1[/:：]6/);
          expect(answer).toMatch(/ABS/i);
          expect(answer).toMatch(/PVC/i);
        } else
          expect(answer).toMatch(/放不|不够|不下|不建议|不适合|不能|超出|偏矮/);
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
