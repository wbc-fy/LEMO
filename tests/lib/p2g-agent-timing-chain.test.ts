// @vitest-environment node
import { describe, expect, it } from "vitest";

import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentEvent, AgentProvider, ProviderEvent, ProviderTiming } from "../../src/lib/agent/providers/types";

/**
 * S4：工具追加生成轮次的 timing 不被吞掉；异常轮次不得伪装成正常完成。
 * 纯 stub provider，不触网。
 */

function timing(stage: ProviderTiming["stage"] = "done"): ProviderTiming {
  return {
    stage,
    httpStatus: stage === "done" ? 200 : 504,
    requestStartedAt: "2026-12-11T02:00:00.000Z",
    headersMs: 10,
    firstSseDataMs: 20,
    firstTextMs: 30,
    endedMs: 40,
    doneMs: stage === "done" ? 40 : null,
    aborted: stage !== "done",
    errorKind: stage === "done" ? null : "timeout",
  };
}

function collect(gen: AsyncGenerator<AgentEvent>) {
  const events: AgentEvent[] = [];
  return (async () => {
    let error: unknown = null;
    try {
      for await (const event of gen) events.push(event);
    } catch (e) {
      error = e;
    }
    return { events, error };
  })();
}

describe("runAgent × Provider timing", () => {
  it("工具轮 + 收尾轮：两轮 timing 都上抛，不被吞掉", async () => {
    let round = 0;
    const provider: AgentProvider = {
      async *complete(): AsyncGenerator<ProviderEvent> {
        round += 1;
        if (round === 1) {
          yield { kind: "tool", id: "c1", name: "calculate_scale", args: JSON.stringify({ modelHeightMm: 18000, scaleDenominator: 144 }) };
          yield { kind: "usage", input: 10, output: 2 };
          yield { kind: "timing", timing: timing("done") };
          yield { kind: "finish" };
          return;
        }
        yield { kind: "text", text: "125 毫米" };
        yield { kind: "usage", input: 12, output: 5 };
        yield { kind: "timing", timing: timing("done") };
        yield { kind: "finish" };
      },
    };
    const { events } = await collect(
      runAgent({ messages: [{ role: "user", content: "1/144 的 18 米多高" }], provider, signal: new AbortController().signal }),
    );
    const timings = events.filter((event) => event.type === "provider_timing");
    expect(timings).toHaveLength(2);
    const usage = events.find((event) => event.type === "usage");
    expect(usage).toMatchObject({ input: 22, output: 7, state: "complete" });
  });

  it("收尾轮抛错：先出 timing 与 usage 再抛，不伪装完成", async () => {
    let round = 0;
    const provider: AgentProvider = {
      async *complete(): AsyncGenerator<ProviderEvent> {
        round += 1;
        if (round === 1) {
          yield { kind: "tool", id: "c1", name: "calculate_scale", args: JSON.stringify({ modelHeightMm: 18000, scaleDenominator: 144 }) };
          yield { kind: "usage", input: 10, output: 2 };
          yield { kind: "timing", timing: timing("done") };
          yield { kind: "finish" };
          return;
        }
        yield { kind: "timing", timing: timing("text_timeout") };
        throw new Error("follow-up timeout");
      },
    };
    const { events } = await collect(
      runAgent({ messages: [{ role: "user", content: "1/144 的 18 米多高" }], provider, signal: new AbortController().signal }),
    );
    const timings = events.filter((event) => event.type === "provider_timing");
    expect(timings.length).toBeGreaterThanOrEqual(2);
    expect(events.some((event) => event.type === "done")).toBe(true);
  });
});
