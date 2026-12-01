import { describe, expect, it } from "vitest";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentProvider, AgentEvent, ProviderEvent } from "../../src/lib/agent/providers/types";

function fakeProvider(rounds: ProviderEvent[][]): AgentProvider {
  let i = 0;
  return {
    async *complete() {
      const r = rounds[i++];
      if (!r) throw new Error("no more rounds");
      for (const ev of r) yield ev;
    },
  };
}

const toolRound: ProviderEvent[] = [
  { kind: "tool", id: "c1", name: "calculate_scale", args: '{"realLengthMm":18000,"scale":144}' },
  { kind: "finish" },
];

async function collect(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe("runAgent 兜底收尾", () => {
  it("第二轮模型失败且已有工具结果 → 模板收尾 + done", async () => {
    const provider: AgentProvider = {
      async *complete(_req, signal) {
        void signal;
        const state = (provider as unknown as { n?: number }).n ?? 0;
        (provider as unknown as { n?: number }).n = state + 1;
        if (state === 0) {
          yield* toolRound;
        } else {
          throw new Error("free tier hang");
        }
      },
    };
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "18米 1/144 多高" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    const types = events.map((e) => e.type);
    expect(types).toContain("tool_result");
    expect(types[types.length - 1]).toBe("done");
    const summary = events.filter((e) => e.type === "text_delta").map((e) => (e as { text: string }).text).join("");
    expect(summary).toContain("工具算出的结果");
    expect(summary).toContain("125");
  });

  it("首轮模型失败 → 向上抛（诚实报错路径）", async () => {
    const provider = fakeProvider([]);
    await expect(
      collect(runAgent({ messages: [{ role: "user", content: "hi" }], provider, signal: AbortSignal.timeout(5000) })),
    ).rejects.toThrow();
  });

  it("工具循环上限：到顶后不再提供工具定义", async () => {
    let seenTools: number[] = [];
    const provider: AgentProvider = {
      async *complete(req) {
        seenTools.push(req.tools.length);
        yield* toolRound;
      },
    };
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "x" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(seenTools[0]).toBeGreaterThan(0);
    expect(seenTools[seenTools.length - 1]).toBe(0);
    expect(events[events.length - 1].type).toBe("done");
  });
});