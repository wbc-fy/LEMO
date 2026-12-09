import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildContextMessages } from "../../src/lib/agent/context";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentEvent, AgentProvider, ProviderEvent } from "../../src/lib/agent/providers/types";

/**
 * 第一批（P2-B）隔离断言：知识模块**尚未接线**，Agent 行为必须与接入前完全一致。
 * 一旦有人提前把知识客户端塞进编排/上下文，这里会立刻失败。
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

describe("knowledge 与 Agent 的隔离（第一批）", () => {
  it("编排器与上下文模块不引用 knowledge 客户端", () => {
    const files = [
      "src/lib/agent/orchestrator.ts",
      "src/lib/agent/context.ts",
      "src/app/api/agent/chat/route.ts",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, `${file} 不应在第一批引用知识模块`).not.toMatch(/lib\/knowledge|knowledge\/client/);
    }
  });

  it("无知识证据时，fake provider 的回答与历史完全一致", async () => {
    const messages = buildContextMessages(
      [
        { role: "user", content: "发布笔记最多几张图" },
        { role: "assistant", content: "最多九张哦" },
      ],
      "那 GIF 呢",
    );
    const events = await collect(
      runAgent({
        messages,
        provider: fakeProvider([[{ kind: "text", text: "GIF 也按图片算" }, { kind: "finish" }]]),
        signal: new AbortController().signal,
      }),
    );
    const text = events
      .filter((event): event is Extract<AgentEvent, { type: "text_delta" }> => event.type === "text_delta")
      .map((event) => event.text)
      .join("");
    expect(text).toBe("GIF 也按图片算");
    // 上下文里不得出现任何证据标记
    const joined = messages.map((message) => message.content).join("\n");
    expect(joined).not.toMatch(/\[S\d\]|证据/);
  });

  it("工具任务仍然走原有工具链（知识模块不介入确定性任务）", async () => {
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
    expect((tool?.result as { modelLengthMm: number }).modelLengthMm).toBeCloseTo(125, 0);
  });
});
