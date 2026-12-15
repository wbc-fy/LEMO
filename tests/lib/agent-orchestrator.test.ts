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

/** 收集到异常为止：返回已收到的事件 + 抛出的错误（验证"异常前已取得的用量"） */
async function collectUntilError(gen: AsyncGenerator<AgentEvent>): Promise<{ events: AgentEvent[]; error: unknown }> {
  const events: AgentEvent[] = [];
  try {
    for await (const e of gen) events.push(e);
  } catch (error) {
    return { events, error };
  }
  return { events, error: null };
}

const usageOf = (events: AgentEvent[]) =>
  events.find((e) => e.type === "usage") as { type: "usage"; input: number; output: number; state: "complete" | "partial" | "unknown" } | undefined;

/** 每轮先发 events 再抛错（模拟"拿到 usage 后连接断了"） */
function providerThenThrow(events: ProviderEvent[], error: Error): AgentProvider {
  return {
    async *complete() {
      for (const ev of events) yield ev;
      throw error;
    },
  };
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

describe("runAgent 用量语义（真实编排器 + mock provider）", () => {
  it("正常完成但 provider 未返回 usage → known=false（未知用量，不是 0 消耗）", async () => {
    const provider = fakeProvider([[{ kind: "text", text: "你好" }, { kind: "finish" }]]);
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "hi" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(usageOf(events)).toMatchObject({ input: 0, output: 0, state: "unknown" });
    expect(events[events.length - 1].type).toBe("done");
  });

  it("首轮收到 usage 后异常 → 先交出已取得的 token，再抛错", async () => {
    const provider = providerThenThrow(
      [{ kind: "usage", input: 7, output: 3 }, { kind: "text", text: "半句" }],
      new Error("stream broke"),
    );
    const { events, error } = await collectUntilError(
      runAgent({ messages: [{ role: "user", content: "hi" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(error).toBeInstanceOf(Error);
    expect(usageOf(events)).toMatchObject({ input: 7, output: 3, state: "partial" });
  });

  it("多轮工具调用：前轮有 usage、后轮失败 → 保留累计 token 并走兜底收尾", async () => {
    const rounds: ProviderEvent[][] = [
      [{ kind: "usage", input: 10, output: 5 }, ...toolRound],
      [],
    ];
    let n = 0;
    const provider: AgentProvider = {
      async *complete() {
        if (n === 0) {
          n += 1;
          for (const ev of rounds[0]) yield ev;
          return;
        }
        throw new Error("follow-up round failed");
      },
    };
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "18米 1/144 多高" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(usageOf(events)).toMatchObject({ input: 10, output: 5, state: "partial" });
    expect(events[events.length - 1].type).toBe("done");
    expect(events.some((e) => e.type === "tool_result")).toBe(true);
  });

  it("多轮完整：各轮 usage 累加，known=true", async () => {
    let n = 0;
    const provider: AgentProvider = {
      async *complete() {
        if (n === 0) {
          n += 1;
          yield { kind: "usage", input: 10, output: 5 };
          yield* toolRound;
          return;
        }
        yield { kind: "usage", input: 3, output: 2 };
        yield { kind: "finish" };
      },
    };
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "18米 1/144 多高" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(usageOf(events)).toMatchObject({ input: 13, output: 7, state: "complete" });
    expect(events[events.length - 1].type).toBe("done");
  });

  it("provider 没产生任何事件就抛错 → unknown（不能认定模型未执行）", async () => {
    const provider = providerThenThrow([], new Error("connect refused"));
    const { events, error } = await collectUntilError(
      runAgent({ messages: [{ role: "user", content: "hi" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(error).toBeInstanceOf(Error);
    expect(usageOf(events)).toMatchObject({ input: 0, output: 0, state: "unknown" });
  });

  it("前轮有 usage、后轮正常结束但没给 usage → partial", async () => {
    let n = 0;
    const provider: AgentProvider = {
      async *complete() {
        if (n === 0) {
          n += 1;
          yield { kind: "usage", input: 6, output: 4 };
          yield* toolRound;
          return;
        }
        yield { kind: "text", text: "收尾" };
        yield { kind: "finish" };
      },
    };
    const events = await collect(
      runAgent({ messages: [{ role: "user", content: "18米 1/144 多高" }], provider, signal: AbortSignal.timeout(5000) }),
    );
    expect(usageOf(events)).toMatchObject({ input: 6, output: 4, state: "partial" });
    expect(events[events.length - 1].type).toBe("done");
  });

  it("明确在调用模型前失败（provider 未就绪）→ complete 0/0", async () => {
    const { events, error } = await collectUntilError(
      runAgent({
        messages: [{ role: "user", content: "hi" }],
        provider: {} as AgentProvider,
        signal: AbortSignal.timeout(5000),
      }),
    );
    expect(error).toBeInstanceOf(Error);
    expect(usageOf(events)).toMatchObject({ input: 0, output: 0, state: "complete" });
  });
});
it("异步检索只展示最终回答，并合并多次真实用量",async()=>{
  const events=await collect(runAgent({
    messages:[], signal:AbortSignal.timeout(5000),
    publicTools:[{name:"lookup",description:"查询",parameters:{},run:async()=>({hit:1})}],
    provider:fakeProvider([
      [{kind:"text",text:"正在调用"},{kind:"tool",name:"lookup",args:"{}",id:"a"},{kind:"usage",input:4,output:2}],
      [{kind:"text",text:"最终答复"},{kind:"usage",input:7,output:3}],
    ]),
  }));
  expect(events.filter(e=>e.type==="text_delta")).toEqual([{type:"text_delta",text:"最终答复"}]);
  expect(events).toContainEqual({type:"tool_result",name:"lookup",result:{hit:1}});
  expect(usageOf(events)).toMatchObject({input:11,output:5,state:"complete"});
});

it("模型输出模拟调用标签时不泄露协议或让标记落入历史", async()=>{
  const {events,error}=await collectUntilError(runAgent({
    messages:[],signal:AbortSignal.timeout(5000),publicTools:[],
    provider:fakeProvider([[{kind:"text",text:"<｜｜DS"},{kind:"text",text:"ML｜｜ calls>"}]]),
  }));
  expect(error).toBeTruthy();
  expect(events.some(e=>e.type==="text_delta")).toBe(false);
});
