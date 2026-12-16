import { it, expect, vi, afterEach } from "vitest";
import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import { officialSummary } from "../../src/lib/knowledge/official-model";
import type { Kit } from "../../src/lib/knowledge/public-index";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const records = ["高达", "ザク", "扎古"].map((name, i) => ({
  id: "bandai00230400" + i,
  updated: "v1",
  name,
  brand: "万代",
  grade: "HG",
  scale: "1/144",
  aliases: i === 1 ? "ZAKU 扎古" : "",
  priceJpy: i ? "" : "500",
  sourceUrl: "https://kotobukiya-us.com/products/19052607391" + i,
}));
function setup() {
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  const session = catalogTools(new AbortController().signal);
  const run = (name: string, args: unknown) =>
    session.tools.find((t) => t.name === name)!.run(args);
  return { run, session };
}
it("同一轮支持多语种别名、硬约束和多组比较，只授权已返回的候选", async () => {
  const api = vi.fn(async () =>
    Response.json({ totalItems: 3, items: records }),
  );
  vi.stubGlobal("fetch", api);
  const { run, session } = setup();
  const found = await run("search_models", {
    groups: [
      { any: ["zaku"] },
      { any: ["扎古"], maxJpy: 800 },
      { grade: "hg", exclude: ["扎古"] },
    ],
  });
  expect(found).toMatchObject([{ count: 1 }, { count: 0 }, { count: 1 }]);
  expect(session.citations).toHaveLength(0);
  expect(
    await run("compare_models", {
      keys: ["K9"],
      recommend: true,
      online: true,
    }),
  ).toHaveProperty("error");
  expect(
    await run("compare_models", {
      keys: ["K2", "K1"],
      recommend: true,
      online: false,
    }),
  ).toMatchObject([{ marker: "[S1]" }, { marker: "[S2]" }]);
  expect(session.citations.map((c) => c.title)).toEqual(["高达", "ザク"]);
  expect(api).toHaveBeenCalledTimes(1);
  expect(
    await setup().run("compare_models", {
      keys: ["K1"],
      recommend: true,
      online: false,
    }),
  ).toHaveProperty("error");
});
it("外部失败保留站内档案，厂商查询只向固定商品端点发送匿名请求", async () => {
  const { run, session } = setup();
  const api = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.startsWith("http://pb.test"))
      return Response.json({ items: records, totalItems: 3 });
    if (input.endsWith("0.js")) throw Error("timeout");
    if (init?.redirect !== "error" || init.headers) throw Error();
    return Response.json({
      title: "ザク",
      description: "<p>New parts</p>",
      handle: "190526073911",
    });
  });
  vi.stubGlobal("fetch", api);
  await run("search_models", { groups: [{}] });
  expect(
    await run("compare_models", {
      keys: ["K1", "K2"],
      recommend: false,
      online: true,
    }),
  ).toMatchObject([{ online: false }, { online: true }]);
  expect(session.citations[1].excerpt).toContain("New parts");
  expect(session.citations[0].excerpt).toContain("500 日元");
  const signal = new AbortController().signal;
  for (const sourceUrl of [
    "https://kotobukiya-us.com.attacker.invalid/products/190526073911",
    "https://kotobukiya-us.com/products/190526073911?url=x",
  ]) {
    expect(await officialSummary({ sourceUrl } as Kit, signal)).toBe("");
  }
  expect(api).toHaveBeenCalledTimes(3);
});

it("DeepSeek 自主规划，最终撰写仅接收本轮已核对档案，首选可为非首条", async () => {
  const { session } = setup();
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const api = vi.fn(async () =>
    Response.json({ totalItems: 3, items: records }),
  );
  vi.stubGlobal("fetch", api);
  const replies = [
    { action: "search_models", args: { groups: [{ grade: "HG" }] } },
    { action: "compare_models", args: { keys: ["K1", "K3"], online: false } },
    { reply: "选扎古 [S2]。", pick: "S2" },
  ];
  let rounds = 0;
  const provider = plannedProvider(
    {
      async *complete(req) {
        expect(req.json).toBe(rounds < 2);
        expect(req.tools).toHaveLength(0);
        const input = req.messages.at(-1)!.content;
        if (rounds === 0) expect(input).not.toContain("[S8]");
        if (rounds === 1) expect(input).toContain("K3");
        if (rounds === 2) {
          expect(input).toContain("扎古");
          expect(input).not.toContain("ザク");
        }
        yield {
          kind: "text",
          text:
            rounds++ === 2
              ? "PICK=S2\n选扎古 [S2]。"
              : JSON.stringify(replies[rounds - 1]),
        };
        yield { kind: "usage", input: 5, output: 1 };
      },
    },
    session,
  );
  const events = [];
  for await (const ev of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "assistant", content: "之前 [S8]" },
      { role: "user", content: "想换一款" },
    ],
  }))
    events.push(ev);
  expect(rounds).toBe(3);
  expect(session.pick).toBe("S2");
  expect(events.filter((e) => e.type === "text_delta")).toEqual([
    { type: "text_delta", text: "选扎古 [S2]。" },
  ]);
  expect(events).toContainEqual({
    type: "usage",
    input: 15,
    output: 3,
    state: "complete",
  });
});

it("厂商目录只补充同编号同名的站内档案，忽略同名以外的站外结果", async () => {
  const { run } = setup();
  const items = records.map((k) => ({ ...k, brand: "寿屋", updated: "v2" }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) =>
      input.includes("products.json")
        ? Response.json({
            products: [
              {
                title: items[0].name,
                handle: "190526073910",
                body_html: "<p>From Example series</p>",
              },
              {
                title: "其他",
                handle: "190526073911",
                body_html: "From Example series",
              },
            ],
          })
        : Response.json({ items, totalItems: items.length }),
    ),
  );
  expect(
    await run("search_models", {
      groups: [{ brand: "寿屋", any: ["example"] }],
    }),
  ).toMatchObject([{ count: 1 }]);
});
