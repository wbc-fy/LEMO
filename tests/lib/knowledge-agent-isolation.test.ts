import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildContextMessages } from "../../src/lib/agent/context";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentEvent, AgentProvider, ProviderEvent } from "../../src/lib/agent/providers/types";

/**
 * 接线后的隔离断言（取代第一批的"完全不引用"断言）。
 *
 * P2-C 之后路由**应当**引用知识模块，但必须满足：
 * - 编排器（orchestrator）不感知知识服务，工具与生成逻辑不变；
 * - 路由中的检索只发生在 `send("start")` 之后、`runAgent` 之前，且只有一处；
 * - 无证据时上下文里不出现任何证据标记。
 */
function fakeProvider(rounds: ProviderEvent[][]): AgentProvider {
  let index = 0;
  return {
    async *complete() {
      const round = rounds[index++];
      if (!round) throw new Error("no more rounds");
      for (const event of round) yield event;
    },
  };
}

async function collect(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const event of gen) out.push(event);
  return out;
}

describe("接线后的边界", () => {
  it("编排器不引用知识模块（生成与工具链路保持独立）", () => {
    const source = readFileSync("src/lib/agent/orchestrator.ts", "utf8");
    expect(source).not.toMatch(/lib\/knowledge|knowledge\/client|knowledge\/turn/);
  });

  it("路由里检索位于 start 之后、runAgent 之前，且只调用一次", () => {
    const source = readFileSync("src/app/api/agent/chat/route.ts", "utf8");
    const startAt = source.indexOf('send("start"');
    const turnAt = source.indexOf("runKnowledgeTurn(");
    const agentAt = source.indexOf("runAgent({");
    expect(startAt).toBeGreaterThan(-1);
    expect(turnAt).toBeGreaterThan(startAt);
    expect(agentAt).toBeGreaterThan(turnAt);
    // 一轮只调用一次
    expect(source.split("runKnowledgeTurn(").length - 1).toBe(1);
  });

  it("用户取消/总超时后不再调用生成模型", () => {
    const source = readFileSync("src/app/api/agent/chat/route.ts", "utf8");
    const guardAt = source.indexOf("req.signal.aborted || signal.aborted");
    const agentAt = source.indexOf("runAgent({");
    expect(guardAt).toBeGreaterThan(-1);
    expect(agentAt).toBeGreaterThan(guardAt);
  });

  it("无证据时上下文不含引用标记", () => {
    const messages = buildContextMessages([{ role: "user", content: "旧问题" }], "新问题");
    const joined = messages.map((message) => message.content).join("\n");
    expect(joined).not.toMatch(/\[S\d\]/);
  });

  it("工具任务仍走原有工具链", async () => {
    const events = await collect(
      runAgent({
        messages: buildContextMessages([], "1/144 的 18 米有多长"),
        provider: fakeProvider([
          [
            { kind: "tool", id: "t1", name: "calculate_scale", args: '{"realLengthMm":18000,"scale":144}' },
            { kind: "finish" },
          ],
          [{ kind: "text", text: "大约 125 毫米" }, { kind: "finish" }],
        ]),
        signal: new AbortController().signal,
      }),
    );
    const tool = events.find((event) => event.type === "tool_result") as
      | Extract<AgentEvent, { type: "tool_result" }>
      | undefined;
    expect(tool?.name).toBe("calculate_scale");
  });
});
