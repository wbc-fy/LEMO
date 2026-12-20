import "../fixtures/emptyKitReviews";
import { it, expect, vi, afterEach } from "vitest";
import {
  catalogTools,
  resetTagVocabularyCache,
  typedTargetMatches,
  editionName,
  softComparison,
} from "../../src/lib/knowledge/catalog-tools";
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
  // 一轮内只加载一次模型、帖子摘要、公开帖子关联和评论元数据。未关联时不取评论正文。
  expect(api).toHaveBeenCalledTimes(4);
  expect(api).toHaveBeenCalledWith(
    expect.stringContaining("/collections/comments/records?"),
    expect.anything(),
  );
  expect(JSON.stringify(api.mock.calls)).not.toContain("authorId%2Ctext");
  expect(api).toHaveBeenCalledWith(
    expect.stringContaining("/collections/kits/"),
    expect.anything(),
  );
  expect(api).toHaveBeenCalledWith(
    expect.stringContaining("/collections/posts/"),
    expect.anything(),
  );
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
              ? "PICK=S2\n选扎古 〔S2〕。"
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

function comparisonSetup() {
  const items = records.map((r, i) => ({
    ...r,
    updated: "comparison",
    grade: ["HG", "RG", "MG"][i],
    name: ["HGCE 样品", "RG 样品", "MG 样品"][i],
    productNo: String(1234567 + i),
    priceJpy: ["2200", "3080", ""][i],
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ totalItems: 3, items })),
  );
  return setup();
}
it("逐款保留指定型号，忽略误填等级和组内价格过滤，不能漏掉超支与无价档案", async () => {
  const { run, session } = comparisonSetup();
  const result = await run("search_models", {
    budgetJpy: 2200,
    groups: [
      { target: "HGCE 样品", grade: "HGCE", maxJpy: 2200, offset: 30 },
      { target: "RG 样品", grade: "RG", maxJpy: 2200 },
      { target: "1234569", maxJpy: 2200 },
      { target: "无此款", grade: "PG" },
    ],
  });
  expect(result).toMatchObject([
    { count: 1 },
    { count: 1 },
    { count: 1 },
    { count: 0 },
  ]);
  expect(session.missing).toEqual(["无此款"]);
  await run("compare_models", { keys: ["K1"], online: false });
  expect(session.citations.map((c) => c.title)).toEqual([
    "HGCE 样品",
    "RG 样品",
    "MG 样品",
  ]);
  expect(session.required.size).toBe(3);
  expect(session.eligible("S1")).toBe(true);
  expect(session.eligible("S2")).toBe(false);
  expect(session.eligible("S3")).toBe(false);
  expect(session.budgetStatus("S2")).toContain("880");
  expect(session.budgetStatus("S3")).toContain("未知");
  expect(session.comparisonFact(session.citations[1])).toContain("3080");
});
it("普通价格统计仍过滤超预算和未标价档案", async () => {
  const { run } = comparisonSetup();
  expect(
    await run("search_models", { groups: [{ maxJpy: 2200 }], stats: true }),
  ).toMatchObject([{ count: 1 }]);
});
it("对比引用遗漏时补齐事实，不能把超预算档案设为首选卡片", async () => {
  const { session } = comparisonSetup();
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const replies = [
    JSON.stringify({
      action: "search_models",
      args: {
        budgetJpy: 2000,
        groups: [{ target: "HGCE 样品" }, { target: "RG 样品" }],
      },
    }),
    JSON.stringify({
      action: "compare_models",
      args: { keys: ["K1"], online: false },
    }),
    "PICK=S1\nHGCE 样品 [S1] 已超预算。",
  ];
  const provider = plannedProvider(
    {
      async *complete(req) {
        if (!req.json) {
          const msg = req.messages.at(-1)!.content;
          expect(msg).toContain("超预算 1080 日元");
          expect(msg).toContain("超预算 200 日元");
        }
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  let text = "";
  for await (const event of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "预算2000日元，比这两款" },
    ],
  })) {
    if (event.type === "text_delta") text += event.text;
  }
  expect(text).toContain("RG 样品 [S2]，参考价 3080 日元，超预算 1080 日元");
  expect(text).toContain("HGCE 样品 [S1]");
  expect(session.pick).toBe("");
});

it("用户并列给出完整型号，规划器翻译或省略版本后仍逐款回查", async () => {
  const items = records.slice(0, 2).map((r, i) => ({
    ...r,
    updated: "full" + i,
    name: "HG 1/144 Example " + i + " (Custom Use)",
  }));
  vi.stubGlobal("fetch", async () =>
    Response.json({ totalItems: items.length, items }),
  );
  const { session, run } = setup();
  session.setQuestion(items[1].name + "和" + items[0].name + "对比");
  await run("search_models", {
    groups: [{ target: "误译甲" }, { target: "误译乙" }],
  });
  await run("compare_models", { keys: ["K1"], online: false });
  expect(session.citations.map((c) => c.title)).toEqual([
    items[1].name,
    items[0].name,
  ]);
});
it("查询无结果时不允许模型沿用上轮引用编造比较", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ totalItems: 0, items: [] }),
  );
  const { session } = setup();
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const provider = plannedProvider(
    {
      async *complete(req) {
        yield {
          kind: "text",
          text: req.json
            ? JSON.stringify({
                action: "search_models",
                args: { groups: [{ target: "未收录的型号" }] },
              })
            : "PICK=S1\n这款推荐 [S1]",
        };
      },
    },
    session,
  );
  let answer = "";
  for await (const e of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "推荐未收录的型号" },
    ],
  })) {
    if (e.type === "text_delta") answer += e.text;
  }
  expect(answer).toContain("没查到");
  expect(answer).not.toContain("[S1]");
  expect(session.pick).toBe("");
});

it("没有首选时仍分开说明未知价和超预算", async () => {
  const { session } = comparisonSetup();
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const replies = [
    JSON.stringify({
      action: "search_models",
      args: {
        budgetJpy: 2000,
        groups: [{ target: "HGCE 样品" }, { target: "MG 样品" }],
      },
    }),
    JSON.stringify({
      action: "compare_models",
      args: { keys: ["K1", "K2"], online: false },
    }),
    "PICK=NONE\n两款都超预算 [S1] [S2]",
  ];
  const provider = plannedProvider(
    {
      async *complete() {
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  let text = "";
  for await (const e of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [{ role: "user", content: "2000日元，两款都要核对" }],
  }))
    if (e.type === "text_delta") text += e.text;
  expect(text).toContain("超预算 200 日元");
  expect(text).toContain("参考价未知");
  expect(text).not.toContain("两款都超预算");
});
it.each([
  ["清空上面的颜色、工艺等全部限制，换个需求，选军武风", false],
  ["改看厚甲机甲", false],
  ["改看厚甲机甲，其他条件不变", true],
] as const)("计划历史按用户要求重置：%s", async (content, inherit) => {
  const { session } = setup();
  session.previous.set("前款1", "abc");
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const provider = plannedProvider(
    {
      async *complete(req) {
        const data = JSON.parse(req.messages.at(-1)!.content);
        expect(data.conversation.length).toBe(inherit ? 3 : 1);
        expect(data.previous.length).toBe(inherit ? 1 : 0);
        yield {
          kind: "text",
          text: '{"action":"search_appearance","args":{"kind":"机甲","traits":[["军事"]]}}',
        };
      },
    },
    session,
  );
  const events = [];
  for await (const e of provider.complete(
    {
      messages: [
        { role: "user", content: "不要电镀" },
        { role: "assistant", content: "待核 [S1]" },
        { role: "user", content },
      ],
      tools: session.tools,
    },
    AbortSignal.timeout(3000),
  ))
    events.push(e);
  expect(events.some((e) => e.kind === "tool")).toBe(true);
});

it("用户只要两款时不让第四款污染指代，明确点名的型号不受上限影响", async () => {
  const { run, session } = comparisonSetup();
  session.setQuestion("我要厚甲机甲，帮我挑两款对比");
  await run("search_models", {
    groups: [{ grade: "HG" }, { grade: "RG" }, { grade: "MG" }],
  });
  await run("compare_models", { keys: ["K1", "K2", "K3"], online: false });
  expect(session.citations).toHaveLength(2);
  expect(session.required.size).toBe(2);
  const other = comparisonSetup();
  other.session.setQuestion("之前两款加上MG样品，全部比较");
  await other.run("search_models", {
    groups: [
      { target: "HGCE 样品" },
      { target: "RG 样品" },
      { target: "MG 样品" },
    ],
  });
  await other.run("compare_models", {
    keys: ["K1", "K2", "K3"],
    online: false,
  });
  expect(other.session.citations).toHaveLength(3);
});

it("页面标价展示但不冒充预算报价", () => {
  const { session } = setup();
  expect(
    session.comparisonFact({
      marker: "S1",
      title: "测试",
      sourceId: "kits/abc",
      section: "模型档案",
      href: "/kits/abc",
      indexVersion: "a",
      excerpt: "页面标价（非实时） 2,420 日元（含税） · 其他",
    }),
  ).toContain("2,420 日元（含税），可用于预算的报价未知");
});

it("点名成品时品类尾词可拆分，不混用不同品牌、拼装或其他版本", () => {
  const target = {
    name: "战星辰 Z-8 Cub 突击机甲",
    brand: "暗源 JOYTOY",
    productNo: "",
    productType: "成品",
  };
  for (const prefix of ["暗源 JOYTOY", "JOYTOY", "暗源", ""])
    expect(
      typedTargetMatches(prefix + " " + target.name + " 成品", target),
    ).toBe(true);
  for (const name of [
    "寿屋 " + target.name + " 成品",
    target.name + " 拼装",
    target.name + " 豪华版 成品",
    "成品",
  ])
    expect(typedTargetMatches(name, target)).toBe(false);
});

it("追问按已引用的唯一档案绑定，换款和明确新型号不绑定", async () => {
  const { referencedModels, namedReturn } =
    await import("../../src/lib/knowledge/catalog-planner");
  expect(
    namedReturn("回到摩动核 MNP-XH03 敖丙普通版，能把刚才的反馈算给它吗？"),
  ).toBe("摩动核 MNP-XH03 敖丙普通版");
  expect(namedReturn("回到之前的话题，怎么修桩？")).toBeUndefined();
  expect(namedReturn("改看AMS-129和AMS-119，有什么区别？")).toBeUndefined();
  const refs = new Map([
    ["前款2", "A"],
    ["上轮首选", "A"],
  ]);
  for (const q of [
    "能确定是膝盖紧还是腰部紧吗？不要混用威武色版。",
    "能确定是哪个零件会掉吗？",
    "只看这两款，哪款能确认是金色电镀？",
  ])
    expect(referencedModels(refs, q)).toEqual(["前款2"]);
  for (const q of [
    "再查另一款",
    "这款和 RG 00 Raiser 比呢",
    "换个需求",
    "重新选款",
    "给我推荐别的",
  ])
    expect(referencedModels(refs, q)).toEqual([]);
  refs.set("前款4", "B");
  expect(referencedModels(refs, "只看这两款，哪款能确认是金色电镀？")).toEqual([
    "前款2",
    "前款4",
  ]);
  expect(referencedModels(refs, "膝盖紧吗？")).toEqual([]);
  expect(referencedModels(refs, "刚才推荐的那款呢？")).toEqual(["上轮首选"]);
});

it("档案版本括号与用户省略括号等价，尾码和版别仍然隔离", () => {
  const v = editionName("摩动核 MNP-XH03E 地会星 寒龙子 敖丙（精制版）");
  expect(v).toBe(editionName("摩动核 MNP-XH03E 地会星 寒龙子 敖丙精制版"));
  expect(v).not.toBe(editionName("摩动核 MNP-XH03 地会星 寒龙子 敖丙普通版"));
  expect(v).not.toBe(editionName("摩动核 MNP-XH03T 地会星 寒龙子 敖丙彩透版"));
});

it("双款偏好可按覆盖度排序，但明确硬约束和跨轮要求不放宽", () => {
  const q = "找两款金色、重装、骑士风格的机甲，比较外观";
  expect(softComparison(q)).toBe(true);
  for (const h of [
    "必须是金色",
    "只要电镀",
    "不要重装",
    "两款都得有盾牌",
    "一定要金色",
  ]) {
    expect(softComparison(q, h)).toBe(false);
    expect(softComparison(q + h)).toBe(false);
  }
});

it("区分来源站点、摘要与直接引语", async () => {
  const { reviewWording } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const refs = [
    { excerpt: "玩家观察·Pocchi公开摘要（零件易掉）〔评123456789abc〕" },
  ];
  expect(reviewWording("日本玩家 Poggi 公开摘要，原话是“零件易掉”", refs)).toBe(
    "Pocchi 公开摘要，反馈摘要为零件易掉",
  );
  expect(reviewWording("GUNDAM 零件易掉", refs)).toBe("GUNDAM 零件易掉");
  expect(reviewWording("作者原话是“零件易掉”", [])).toBe(
    "作者原话是“零件易掉”",
  );
});

it("型号称谓由当轮档案渲染，不允许历史编号越界或重复引用", async () => {
  const { renderKitNames } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const rows = [
    { marker: "S1", sourceId: "kits/cnmodel00000028", title: "敖丙（精制版）" },
  ];
  expect(renderKitNames("【款1】 [S1] 偏紧，【款2】", rows)).toBe(
    "敖丙(精制版) [S1] 偏紧，未核实型号",
  );
});

it("规划器同时给出型号和占位符时只显示一次名称", async () => {
  const { renderKitNames } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const rows = [
    {
      marker: "S1",
      sourceId: "kits/cnmodel00000026",
      title: "MNP-XH03 地会星 寒龙子 敖丙",
    },
  ];
  const name = "摩动核 " + rows[0].title;
  for (const text of [name + "【款1】", "【款1】" + name]) {
    const answer = renderKitNames(text, rows);
    expect(answer.match(/MNP-XH03/g)).toHaveLength(1);
    expect(answer).toContain("[S1]");
  }
});

it("同款译名带双空格时不重复渲染已有的名称与编号", async () => {
  const { renderKitNames } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const rows = [
    {
      marker: "S2",
      sourceId: "kits/auto48d9984392a",
      title: "MGEX 1/100 强袭自由高达  机械透明版",
    },
  ];
  const name = "万代 MGEX 1/100 强袭自由高达 机械透明版 [S2]";
  expect(renderKitNames("【款2】" + name, rows)).toBe(name);
});

it("全名位于句首时，句末及后续同款占位符只补引文", async () => {
  const { renderKitNames } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const rows = [
    {
      marker: "S1",
      sourceId: "kits/cnmodel00000028",
      title: "MNP-XH03E 地会星 寒龙子 敖丙（精制版）",
    },
  ];
  for (const s of [
    "摩动核 MNP-XH03E 地会星 寒龙子 敖丙精制版，组合略紧【款1】。",
    "【款1】有反馈，追问【款1】。",
  ]) {
    const answer = renderKitNames(s, rows);
    expect(answer.match(/MNP-XH03E/g)).toHaveLength(1);
    expect(answer).toContain("[S1]");
  }
});

it("同一份公开摘要里混用方括号或全角括号仍指向同一档案", async () => {
  const { renderKitNames } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const rows = [
    {
      marker: "S1",
      sourceId: "kits/auto05859d629d6",
      title: "HG 1/144 基拉祖鲁 AMS-129",
    },
  ];
  const text = renderKitNames(
    "Pocchi公开摘要[款1]只给了一条玩家观察［款1］，提到零件易掉【款1】。",
    rows,
  );
  expect(text.match(/AMS-129/g)).toHaveLength(1);
  expect(text).not.toContain("款1");
  expect(text.match(/S1/g)).toHaveLength(3);
});

function originSetup() {
  const items = [
    {
      id: "bandai990000001",
      updated: "v1",
      name: "HG 1/144 扎古II",
      brand: "万代",
      grade: "HG",
      scale: "1/144",
      productType: "拼装",
      sourceUrl: "https://example.com/products/1",
    },
    {
      id: "cnmodel00000008",
      updated: "v1",
      name: "突击型锋狼",
      brand: "酋长大陆",
      grade: "other",
      scale: "1/18",
      productType: "拼装",
      sourceUrl: "https://www.hpoi.net/hobby/130970",
    },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ totalItems: items.length, items })),
  );
  return setup();
}

it("用户说国内时只召回国内品牌，点名款仍按原话核对", async () => {
  const { run, session } = originSetup();
  session.setQuestion("国内小比例可动的人形机甲，拼装的");
  const domestic = (await run("search_models", { groups: [{}] })) as {
    count: number;
    rows: string[];
  }[];
  expect(domestic[0].count).toBe(1);
  expect(domestic[0].rows[0]).toContain("酋长大陆");
  // 用户明确点名万代时，产地条件不能让点名款查不到。
  expect(
    await run("search_models", {
      groups: [{ target: "万代 HG 1/144 扎古II" }],
    }),
  ).toMatchObject([{ count: 1 }]);
});

it("产地条件跨轮继承，问价格不等于限定产地", async () => {
  const { run, session } = originSetup();
  session.setQuestion(
    "要机甲，军事风",
    "给我推荐一下国内小比例可动人形机甲\n我不是说国内了吗",
  );
  expect(await run("search_models", { groups: [{}] })).toMatchObject([
    { count: 1 },
  ]);
  const price = originSetup();
  price.session.setQuestion("国内价格多少");
  expect(
    await price.run("search_models", { groups: [{}], stats: true }),
  ).toMatchObject([{ count: 2 }]);
});

it("规划器误把海外款当首选时，按产地限制拦下并清空推荐卡", async () => {
  const { session } = originSetup();
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const replies = [
    JSON.stringify({
      action: "search_models",
      args: { groups: [{ target: "万代 HG 1/144 扎古II" }] },
    }),
    JSON.stringify({
      action: "compare_models",
      args: { keys: ["K1"], online: false },
    }),
    "PICK=S1\n万代 HG 1/144 扎古II [S1] 推荐这款。",
  ];
  const provider = plannedProvider(
    {
      async *complete() {
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  let text = "";
  for await (const e of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "国内小比例机甲，拼装的" },
    ],
  }))
    if (e.type === "text_delta") text += e.text;
  expect(session.pick).toBe("");
  expect(text).toContain("没有能确认是国内品牌");
  expect(text).not.toContain("推荐这款");
});

it("有档案时允许模型用经验补充体验，但要求标明不是档案事实", async () => {
  const { session } = setup();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ totalItems: 3, items: records })),
  );
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const replies = [
    JSON.stringify({
      action: "search_models",
      args: { groups: [{ target: "高达" }] },
    }),
    JSON.stringify({
      action: "compare_models",
      args: { keys: ["K1"], online: false },
    }),
    "PICK=S1\n高达 [S1] 可以，我的经验是关节偏紧。",
  ];
  let finalSystem = "";
  const provider = plannedProvider(
    {
      async *complete(req) {
        if (!req.json) finalSystem = req.messages.at(-1)!.content;
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  let text = "";
  for await (const e of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "高达怎么样，值得买吗" },
    ],
  }))
    if (e.type === "text_delta") text += e.text;
  expect(finalSystem).toContain("不是复读档案的检索器");
  expect(finalSystem).toContain("经验判断");
  expect(text).toContain("我的经验是关节偏紧");
});

it("普通选款查不到档案时给经验方向，不甩死路也不伪造引用", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ totalItems: 0, items: [] })),
  );
  const { session } = setup();
  session.setQuestion("推荐一款机甲");
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const search = JSON.stringify({
    action: "search_models",
    args: { groups: [{}] },
  });
  const replies = [
    search,
    search,
    "PICK=NONE\n档案里没收录，按经验可以先看几家常见厂商 [S1]。",
  ];
  let finalSystem = "";
  const provider = plannedProvider(
    {
      async *complete(req) {
        if (!req.json) finalSystem = req.messages.at(-1)!.content;
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  let text = "";
  for await (const e of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "推荐一款机甲" },
    ],
  }))
    if (e.type === "text_delta") text += e.text;
  expect(finalSystem).toContain("没有可引用的站内档案");
  expect(text).toContain("按经验");
  expect(text).not.toContain("[S1]");
  expect(session.pick).toBe("");
});

const tagIntent = {
  category: ["机甲"],
  origin: "国内" as const,
  productType: ["拼装"],
  scalePreferred: ["1/144", "1/18"],
  styleMust: ["军事"],
  playPreferred: ["可动", "耐把玩"],
  exclude: ["积木"],
  candidateNames: ["突击型锋狼", "希露德 驭空型"],
  searchTerms: ["国产 军事 机甲"],
  tagMap: {},
  web: true,
};

it("tag-first 先用模型候选名回库，不让规划器从零想检索词", async () => {
  const { session } = setup();
  session.setIntent(tagIntent);
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const provider = plannedProvider(
    {
      async *complete() {
        throw new Error("tag-first 首步不应调用模型");
      },
    },
    session,
  );
  const events = [];
  for await (const event of provider.complete(
    {
      messages: [
        { role: "system", content: "SYS" },
        { role: "user", content: "国产军事风小比例机甲，拼装，适合把玩" },
      ],
      tools: session.tools,
    },
    AbortSignal.timeout(3000),
  ))
    events.push(event);
  expect(events[0]).toMatchObject({ kind: "tool", name: "search_models" });
  const args = JSON.parse((events[0] as { args: string }).args);
  expect(args.groups[0]).toMatchObject({
    any: ["突击型锋狼", "希露德 驭空型"],
    origin: "国内",
    productType: "拼装",
  });
  expect(events[1]).toEqual({ kind: "finish" });
});

it("tag-first 的 styleMust 进入终稿提示词", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ totalItems: 3, items: records })),
  );
  const { session } = setup();
  session.setIntent({
    ...tagIntent,
    origin: "不限" as const,
    productType: [],
    candidateNames: ["高达"],
  });
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const replies = [
    JSON.stringify({
      action: "compare_models",
      args: { keys: ["K1"], online: false },
    }),
    "PICK=S1\n高达 [S1] 可以。",
  ];
  let finalSystem = "";
  const provider = plannedProvider(
    {
      async *complete(req) {
        if (!req.json) finalSystem = req.messages.at(-1)!.content;
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  for await (const _ of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "军事风小比例机甲，拼装，适合把玩" },
    ],
  })) {
    void _;
  }
  expect(finalSystem).toContain('"styleMust":["军事"]');
  expect(finalSystem).toContain('"scalePreferred":["1/144","1/18"]');
  // 终稿默认短答：首选 + 一句理由，最多一个备选。
  expect(finalSystem).toContain("【篇幅】");
  expect(finalSystem).toContain("80–200");
  expect(finalSystem).toContain("防御性说明");
  expect(finalSystem).toContain("别端着");
});

it("tag-first 注入检索后规划器返回 chat 也能直接回答", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ totalItems: 3, items: records })),
  );
  const { session } = setup();
  session.setIntent({
    ...tagIntent,
    origin: "不限" as const,
    productType: [],
    candidateNames: ["高达"],
  });
  const { plannedProvider } = await import(
    "../../src/lib/knowledge/catalog-planner"
  );
  const { runAgent } = await import("../../src/lib/agent/orchestrator");
  const replies = [
    JSON.stringify({
      action: "chat",
      reply: "累了就先歇会儿，模型又不会跑。",
    }),
  ];
  const provider = plannedProvider(
    {
      async *complete() {
        yield { kind: "text", text: replies.shift()! };
      },
    },
    session,
  );
  let text = "";
  for await (const event of runAgent({
    provider,
    publicTools: session.tools,
    signal: AbortSignal.timeout(5000),
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: "军事风小比例机甲，拼装，适合把玩" },
    ],
  })) {
    if (event.type === "text_delta") text += event.text;
  }
  expect(text).toContain("模型又不会跑");
});

it("tag-first 词表进程级缓存，不重复加载整份快照", async () => {
  resetTagVocabularyCache();
  const fetchSpy = vi.fn(async () =>
    Response.json({ totalItems: 0, items: [] }),
  );
  vi.stubGlobal("fetch", fetchSpy);
  const first = setup().session;
  const v1 = await first.tagVocabulary();
  expect(v1.length).toBeGreaterThan(10);
  const calls = fetchSpy.mock.calls.length;
  const second = setup().session;
  const v2 = await second.tagVocabulary();
  expect(fetchSpy.mock.calls.length).toBe(calls);
  expect(v2).toEqual(v1);
  resetTagVocabularyCache();
});
