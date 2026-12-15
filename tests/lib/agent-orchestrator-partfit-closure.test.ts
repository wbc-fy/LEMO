import { describe, expect, it } from "vitest";

import { runAgent } from "../../src/lib/agent/orchestrator";
import { findTool } from "../../src/lib/agent/registry";
import type { AgentEvent, AgentProvider, ProviderEvent } from "../../src/lib/agent/providers/types";
import { findPartFits, partFitInput, type PartFitDeps } from "../../src/lib/agent/tools/partfit";

/* 15 位 PocketBase 记录 id 形状 */
const KIT_ID = "kit000000000001";
const PART_ID = "part00000000001";

function deps(overrides: Partial<PartFitDeps> = {}): PartFitDeps {
  return {
    async listKits() {
      return [{ id: KIT_ID, name: "独角兽高达", brand: "万代", grade: "MG", scale: "1/100", legacyId: "MG-UC-01", aliases: [] }];
    },
    async searchPublishedParts() {
      return [{ id: PART_ID, title: "浮游炮改件", status: "published" }];
    },
    async queryFits() {
      return [
        {
          partId: PART_ID,
          kitId: KIT_ID,
          title: "浮游炮改件",
          name: "独角兽高达",
          status: "confirmed",
          conditions: "",
          evidence: "",
          test: { date: "2026-12-13", evidence: "卡榫吻合" },
        },
      ];
    },
    async listPublishedPartIds(ids) {
      return ids;
    },
    ...overrides,
  };
}

/** 用真实 findPartFits + fake deps 替换工具实现：结论、结构化字段都走生产代码，但不联网。 */
function withFakePartFitTool(fakeDeps: PartFitDeps): () => void {
  const tool = findTool("find_part_fits")!;
  const original = tool.run;
  tool.run = (args) => findPartFits(partFitInput.parse(args), fakeDeps);
  return () => {
    tool.run = original;
  };
}

function fakeProvider(rounds: ProviderEvent[][]): { provider: AgentProvider; calls: () => number } {
  let calls = 0;
  return {
    calls: () => calls,
    provider: {
      async *complete() {
        const events = rounds[calls] ?? [];
        calls += 1;
        for (const ev of events) yield ev;
      },
    },
  };
}

const partFitCall: ProviderEvent = {
  kind: "tool",
  id: "c1",
  name: "find_part_fits",
  args: '{"kit":"MG-UC-01"}',
};

async function collect(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const event of gen) out.push(event);
  return out;
}

const textOf = (events: AgentEvent[]) =>
  events
    .filter((event): event is { type: "text_delta"; text: string } => event.type === "text_delta")
    .map((event) => event.text)
    .join("");

describe("find_part_fits 确定性收尾：工具成功后跳过第二轮模型", () => {
  it("provider 只被调用一次，SSE 直接给结论 + usage + done，结构化字段未丢", async () => {
    const restore = withFakePartFitTool(deps());
    try {
      const { provider, calls } = fakeProvider([[partFitCall, { kind: "finish" }]]);
      const events = await collect(
        runAgent({ messages: [{ role: "user", content: "MG 独角兽能用浮游炮改件吗" }], provider, signal: AbortSignal.timeout(5000) })
      );

      expect(calls()).toBe(1);
      const text = textOf(events);
      expect(text).toContain("站内公开适配记录结论");
      expect(text).toContain("运营实测");
      expect(text).toContain("2026-12-13");
      expect(text).toContain("已确认");
      expect(text).not.toContain("以下为站内记录结论");
      expect(events.filter((event) => event.type === "usage")).toHaveLength(1);
      expect(events[events.length - 1].type).toBe("done");

      const toolResult = events.find((event) => event.type === "tool_result") as
        | { type: "tool_result"; result: Record<string, unknown> }
        | undefined;
      const items = toolResult!.result.items as Record<string, unknown>[];
      expect(items[0]).toMatchObject({
        fitStatus: "confirmed",
        evidenceType: "verified",
        evidenceDate: "2026-12-13",
        evidenceText: "卡榫吻合",
        identity: { kitName: "独角兽高达", kitId: KIT_ID, partTitle: "浮游炮改件", partId: PART_ID },
      });
      expect(typeof toolResult!.result.conclusion).toBe("string");
      /* 结论替代模型总结：不再产生第二轮 tool 循环事件 */
      expect(events.filter((event) => event.type === "tool_start")).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("本轮模型已输出正文：保留已发出的 text_delta，结论前加分隔", async () => {
    const restore = withFakePartFitTool(deps());
    try {
      const { provider, calls } = fakeProvider([
        [{ kind: "text", text: "我先查一下站内记录。" }, partFitCall, { kind: "finish" }],
      ]);
      const events = await collect(
        runAgent({ messages: [{ role: "user", content: "MG 独角兽能用浮游炮改件吗" }], provider, signal: AbortSignal.timeout(5000) })
      );

      expect(calls()).toBe(1);
      const text = textOf(events);
      expect(text).toContain("我先查一下站内记录。");
      expect(text).toContain("以下为站内记录结论：");
      expect(text).toContain("站内公开适配记录结论");
      expect(text.indexOf("我先查一下站内记录。")).toBeLessThan(text.indexOf("以下为站内记录结论："));
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      restore();
    }
  });

  it("unavailable（无结论）仍走原逻辑：进入第二轮模型", async () => {
    const restore = withFakePartFitTool(
      deps({
        async queryFits() {
          throw new Error("ECONNREFUSED");
        },
      })
    );
    try {
      const { provider, calls } = fakeProvider([
        [partFitCall, { kind: "finish" }],
        [{ kind: "text", text: "站内查询暂时不可用。" }, { kind: "finish" }],
      ]);
      const events = await collect(
        runAgent({ messages: [{ role: "user", content: "MG 独角兽能用浮游炮改件吗" }], provider, signal: AbortSignal.timeout(5000) })
      );

      expect(calls()).toBe(2);
      const text = textOf(events);
      expect(text).toContain("站内查询暂时不可用。");
      expect(text).not.toContain("站内公开适配记录结论");
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      restore();
    }
  });

  it("同一轮多个工具调用不做确定性收尾（其余结果不能丢）", async () => {
    const restore = withFakePartFitTool(deps());
    try {
      const { provider, calls } = fakeProvider([
        [
          partFitCall,
          { kind: "tool", id: "c2", name: "calculate_scale", args: '{"realLengthMm":18000,"scale":144}' },
          { kind: "finish" },
        ],
        [{ kind: "text", text: "已按站内记录与比例换算收尾。" }, { kind: "finish" }],
      ]);
      const events = await collect(
        runAgent({ messages: [{ role: "user", content: "18 米 1/144 多高，能用浮游炮吗" }], provider, signal: AbortSignal.timeout(5000) })
      );

      expect(calls()).toBe(2);
      expect(events.filter((event) => event.type === "tool_result")).toHaveLength(2);
      const text = textOf(events);
      expect(text).toContain("已按站内记录与比例换算收尾。");
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      restore();
    }
  });
});
