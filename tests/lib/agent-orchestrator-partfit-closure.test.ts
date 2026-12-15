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

  it("本轮模型已输出前置正文：正文整段丢弃，最终可见文本只有确定性结论", async () => {
    const restore = withFakePartFitTool(deps());
    try {
      const { provider, calls } = fakeProvider([
        [
          { kind: "text", text: "这个可能装不上，" },
          { kind: "text", text: "我先帮你查一下站内记录。" },
          partFitCall,
          { kind: "finish" },
        ],
      ]);
      const events = await collect(
        runAgent({ messages: [{ role: "user", content: "MG 独角兽能用浮游炮改件吗" }], provider, signal: AbortSignal.timeout(5000) })
      );

      expect(calls()).toBe(1);
      const text = textOf(events);
      /* 模型前置断言（结论为 confirmed）不得与结论冲突地出现在用户可见文本里 */
      expect(text).not.toContain("装不上");
      expect(text).not.toContain("我先帮你查一下");
      expect(text).not.toContain("以下为站内记录结论");
      expect(text).toContain("站内公开适配记录结论");
      expect(text).toContain("已确认");

      /* 冲突可观测性：内部诊断事件记下丢弃的字符数（route 只写日志，不发 SSE） */
      const suppressed = events.filter(
        (event): event is { type: "text_suppressed"; reason: "deterministic_conclusion"; chars: number } =>
          event.type === "text_suppressed"
      );
      expect(suppressed).toHaveLength(1);
      expect(suppressed[0].reason).toBe("deterministic_conclusion");
      expect(suppressed[0].chars).toBe("这个可能装不上，我先帮你查一下站内记录。".length);
      /* 丢弃正文不影响工具结果与收尾顺序 */
      expect(events.filter((event) => event.type === "tool_start")).toHaveLength(1);
      expect(events.filter((event) => event.type === "text_delta")).toHaveLength(1);
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      restore();
    }
  });

  it("unavailable（无结论）不闭包：前置正文 flush 保留，再进入第二轮模型", async () => {
    const restore = withFakePartFitTool(
      deps({
        async queryFits() {
          throw new Error("ECONNREFUSED");
        },
      })
    );
    try {
      const { provider, calls } = fakeProvider([
        [{ kind: "text", text: "我先帮你查一下站内记录。" }, partFitCall, { kind: "finish" }],
        [{ kind: "text", text: "站内查询暂时不可用。" }, { kind: "finish" }],
      ]);
      const events = await collect(
        runAgent({ messages: [{ role: "user", content: "MG 独角兽能用浮游炮改件吗" }], provider, signal: AbortSignal.timeout(5000) })
      );

      expect(calls()).toBe(2);
      const text = textOf(events);
      /* 不闭包 → 缓冲正文必须照原样交给用户（不能因为缓冲而丢） */
      expect(text).toContain("我先帮你查一下站内记录。");
      expect(text).toContain("站内查询暂时不可用。");
      expect(text).not.toContain("站内公开适配记录结论");
      expect(events.filter((event) => event.type === "text_suppressed")).toHaveLength(0);
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      restore();
    }
  });

  it("同一轮多个工具调用不做确定性收尾（前置正文 flush，其余结果不能丢）", async () => {
    const restore = withFakePartFitTool(deps());
    try {
      const { provider, calls } = fakeProvider([
        [
          { kind: "text", text: "我先看看站内记录和比例。" },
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
      expect(text).toContain("我先看看站内记录和比例。");
      expect(text).toContain("已按站内记录与比例换算收尾。");
      expect(events.filter((event) => event.type === "text_suppressed")).toHaveLength(0);
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      restore();
    }
  });

  it("普通工具轮（calculate_scale）不闭包：缓冲正文 flush 生效，照常出现", async () => {
    const { provider } = fakeProvider([
      [
        { kind: "text", text: "我先帮你算一下比例。" },
        { kind: "tool", id: "c1", name: "calculate_scale", args: '{"realLengthMm":18000,"scale":144}' },
        { kind: "finish" },
      ],
      [{ kind: "text", text: "大约 125 毫米。" }, { kind: "finish" }],
    ]);
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "18 米 1/144 多高" }], provider, signal: AbortSignal.timeout(5000) })
    );

    const text = textOf(events);
    /* flush 只能在工具结果之后（是否闭包要等工具结果才能判定），但内容必须完整、只出现一次 */
    expect(text).toContain("我先帮你算一下比例。");
    expect(text).toContain("大约 125 毫米。");
    expect(text.split("我先帮你算一下比例。")).toHaveLength(2);
    const order = events.map((event) => event.type);
    const toolResultIndex = order.indexOf("tool_result");
    const firstTextIndex = order.indexOf("text_delta");
    expect(toolResultIndex).toBeGreaterThanOrEqual(0);
    expect(firstTextIndex).toBeGreaterThan(toolResultIndex);
    expect(events.filter((event) => event.type === "text_suppressed")).toHaveLength(0);
    expect(events[events.length - 1].type).toBe("done");
  });

  it("无工具轮（工具次数到顶后的总结轮）正文仍逐字实时到达，不被合并", async () => {
    let calls = 0;
    let lastTools = -1;
    const provider: AgentProvider = {
      async *complete(req) {
        calls += 1;
        lastTools = req.tools.length;
        if (req.tools.length > 0) {
          yield { kind: "tool" as const, id: `c${calls}`, name: "calculate_scale", args: '{"realLengthMm":18000,"scale":144}' };
          yield { kind: "finish" as const };
          return;
        }
        yield { kind: "text" as const, text: "逐" };
        yield { kind: "text" as const, text: "字" };
        yield { kind: "text" as const, text: "到达" };
        yield { kind: "finish" as const };
      },
    };
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "18 米 1/144 多高" }], provider, signal: AbortSignal.timeout(5000) })
    );

    /* 到顶那一轮没有工具定义（tools.length === 0）→ 不缓冲，三个 text 片段各出一个事件 */
    expect(lastTools).toBe(0);
    const textEvents = events.filter((event) => event.type === "text_delta") as { type: "text_delta"; text: string }[];
    expect(textEvents).toHaveLength(3);
    expect(textEvents.map((event) => event.text)).toEqual(["逐", "字", "到达"]);
    expect(events[events.length - 1].type).toBe("done");
  });
});
