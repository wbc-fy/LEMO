import "../fixtures/emptyKitReviews";
import { it, expect, vi } from "vitest";
import {
  focusedExcerpt,
  lookMatches,
} from "../../src/lib/knowledge/appearance";
import { compact, type Kit } from "../../src/lib/knowledge/public-index";
import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { runAgent } from "../../src/lib/agent/orchestrator";

function kit(name: string, text: string, scale = "1/144"): Kit {
  return {
    name,
    id: name,
    text: name + " " + text,
    search: compact(name + text),
    brand: "寿屋",
    grade: "other",
    updated: "v1",
    sourceUrl: "",
    productType: "拼装",
    productNo: "",
    scale,
    priceJpy: null,
  };
}
it("机娘同义词只算一次，短发和尺寸不能当身材，深处的脸型和风格参与召回", () => {
  const a = kit("Frame Arms Girl A", "short hair 150 mm tall armored");
  const b = kit("Frame Arms Girl B", "petite 小巧");
  const feed = new Map([
    ["#" + compact(b.name), "intro ".repeat(200) + "round face with cat ears"],
  ]);
  const found = lookMatches([a, b, kit("robot", "cat ears")], feed, {
    kind: "机娘",
    traits: [
      ["petite", "小巧"],
      ["圆脸", "round face"],
      ["猫耳", "cat ears"],
      ["short"],
      ["tall"],
      ["red"],
    ],
  });
  expect(found.map((r) => r.coverage)).toEqual([3, 0]);
  expect(found[0].preview).toContain("round face");
  expect(
    focusedExcerpt(
      "intro ".repeat(200) + "does not include cat ears",
      found[0].hits,
      120,
    ),
  ).toContain("not include cat ears");
});
it("机甲区分比例和实物高度、排除项、套件和配件，多项命中靠前", () => {
  const all = [
    kit("robot A", "military"),
    kit("robot B", "sand military 翼 140mm tall"),
    kit("robot C", "sand 全高約200mm"),
    kit("robot D", "sand", "1/100"),
    kit("robot E", "sand red"),
    kit("robot option parts", "sand"),
  ];
  const found = lookMatches(all, undefined, {
    kind: "机甲",
    traits: [
      ["军事", "military"],
      ["沙色", "sand"],
      ["翼", "wing"],
    ],
    exclude: ["red"],
    scale: "1/144",
    maxHeightMm: 150,
  });
  expect(found.map((r) => r.kit.name)).toEqual(["robot B"]);
});
it.each([true, false])(
  "快捷问题直接回答或帮助为空均可正常收尾，查帮助 %s",
  async (lookup) => {
    const session = catalogTools(new AbortController().signal);
    let n = 0;
    const provider = plannedProvider(
      {
        async *complete(req) {
          expect(req.json).toBe(n === 0);
          if (n === 0)
            expect(req.messages.at(-1)?.content).toContain("机娘机甲");
          const text =
            n++ === 0
              ? lookup
                ? JSON.stringify({
                    action: "search_knowledge",
                    args: { query: "zzxyzzy" },
                  })
                : JSON.stringify({
                    action: "chat",
                    args: { reply: "先留水口" },
                  })
              : "PICK=NONE\n先留水口";
          yield { kind: "text", text };
          yield { kind: "usage", input: 5, output: 2 };
        },
      },
      session,
    );
    const events = [];
    for await (const ev of runAgent({
      provider,
      publicTools: session.tools,
      signal: AbortSignal.timeout(3000),
      messages: [
        { role: "system", content: "SYS" },
        { role: "user", content: "鸡娘技甲第一次素组，怎么修水口？" },
      ],
    }))
      events.push(ev);
    expect(events).toContainEqual({ type: "text_delta", text: "先留水口" });
    expect(session.citations).toHaveLength(0);
    expect(n).toBe(lookup ? 2 : 1);
  },
);

it("外观线索仅供筛选，引用再次核对的商品详情，避免缓存旧文案冒充证据", async () => {
  const title = "Frame Arms Girl A",
    handle = "190526073911";
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.startsWith("http://pb.test"))
      return Response.json({
        totalItems: 1,
        items: [
          {
            ...kit(title, ""),
            id: "auto12345678901",
            sourceUrl: "https://kotobukiya-us.com/products/" + handle,
          },
        ],
      });
    if (url.includes("products.json"))
      return Response.json({
        products: [
          { title, handle, body_html: "intro ".repeat(200) + "old cat ears" },
        ],
      });
    return Response.json({
      title,
      handle,
      description: "intro ".repeat(200) + "new cat ears",
    });
  });
  try {
    const session = catalogTools(new AbortController().signal);
    const run = (name: string, args: unknown) =>
      session.tools.find((t) => t.name === name)!.run(args);
    expect(
      await run("search_appearance", {
        kind: "机娘",
        traits: [["猫耳", "cat ears"]],
      }),
    ).toMatchObject({ rows: [{ key: "K1", matched: ["cat ears"] }] });
    expect(session.citations).toHaveLength(0);
    await run("compare_models", { keys: ["K1"], online: false });
    expect(session.citations[0].excerpt).toContain("new cat ears");
    expect(session.citations[0].excerpt).not.toContain("old cat ears");
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("成品参与外观检索，图像近邻不生成虚假命中，硬过滤仍生效", async () => {
  const { decodeVector } = await import("../../src/lib/knowledge/clip");
  const vector = decodeVector(Buffer.alloc(512, 1).toString("base64"))!;
  const target = {
    ...kit("robot 图像款", ""),
    productType: "成品",
    views: [{ tags: [], vector }],
  };
  const others = Array.from({ length: 20 }, (_, i) =>
    kit("robot " + i, "军武风"),
  );
  const input = { kind: "机甲" as const, traits: [["军事"]] };
  const found = lookMatches([...others, target], undefined, input, vector);
  expect(found.find((r) => r.kit === target)).toMatchObject({
    imageRank: 1,
    coverage: 0,
    hits: [],
  });
  expect(
    lookMatches([target], undefined, { ...input, productType: "拼装" }, vector),
  ).toHaveLength(0);
  expect(
    lookMatches([target], undefined, { ...input, maxHeightMm: 100 }, vector),
  ).toHaveLength(0);
  expect(decodeVector("bad")).toBeUndefined();
});

it("外观俗称区分高矮与气质，昵称只用于召回，公开称谓要有不同作者印证", async () => {
  const { playerTerms, consensus } = await import(
    "../../src/lib/knowledge/player-terms"
  );
  expect(playerTerms("MG Zaku II")).toContain("渣古");
  const post = {
    status: "published",
    isAd: false,
    authorId: "a",
    kitId: "1",
    title: "玩家俗称「紫电」",
  };
  const second = { ...post, authorId: "b" };
  expect(consensus([post, post, { ...second, status: "draft" }]).size).toBe(0);
  expect(consensus([post, second]).get("1")).toEqual(["紫电"]);
  expect(consensus([post, second, { ...post, kitId: "2" }]).size).toBe(0);
  expect(
    lookMatches([kit("Frame Arms Girl", "成熟气质 小巧 银发")], undefined, {
      kind: "机娘",
      traits: [["御姐"], ["娇小"], ["银毛"], ["萝莉"]],
    })[0].coverage,
  ).toBe(3);
});

it("追问直接复用历史候选时先重新制定检索计划", async () => {
  const session = catalogTools(new AbortController().signal);
  let i = 0;
  const provider = plannedProvider(
    {
      async *complete() {
        yield {
          kind: "text",
          text:
            i++ === 0
              ? '{"action":"compare_models","args":{"keys":["K2"]}}'
              : '{"action":"search_models","args":{"groups":[{"any":["渣古"]}]}}',
        };
        yield { kind: "usage", input: 5, output: 3 };
      },
    },
    session,
  );
  const events = [];
  for await (const e of provider.complete(
    {
      messages: [
        { role: "system", content: "小乐" },
        { role: "assistant", content: "MG 扎古 [S2]" },
        { role: "user", content: "预算改为2000日元" },
      ],
      tools: session.tools.filter((t) => t.name === "search_models"),
    },
    new AbortController().signal,
  ))
    events.push(e);
  expect(events.filter((e) => e.kind === "usage")).toHaveLength(2);
  expect(events.find((e) => e.kind === "tool")).toMatchObject({
    name: "search_models",
  });
});

it("常见颜色不挤掉只命中稀有风格的候选，也不能放宽硬性限制", () => {
  const gold = Array.from({ length: 22 }, (_, i) =>
    kit("机甲" + i, "金色 重装甲"),
  );
  const rare = kit("机甲稀有", "骑士");
  const q = { kind: "其他" as const, traits: [["金色"], ["重装甲"], ["骑士"]] };
  const list = [...gold, rare];
  expect(lookMatches(list, undefined, q).map((r) => r.kit)).toContain(rare);
  expect(
    lookMatches(list, undefined, { ...q, must: ["金色"] }).map((r) => r.kit),
  ).not.toContain(rare);
  expect(
    lookMatches(list, undefined, { ...q, exclude: ["骑士"] }).map((r) => r.kit),
  ).not.toContain(rare);
});

it("产地是硬过滤：国内只留国内品牌，海外只留海外品牌", () => {
  const domestic = {
    ...kit("robot 国内", "military"),
    brand: "酋长大陆",
    origin: "国内" as const,
  };
  const foreign = {
    ...kit("robot 海外", "military"),
    brand: "万代",
    origin: "海外" as const,
  };
  const all = [domestic, foreign];
  const q = { kind: "机甲" as const, traits: [["军事"]] };
  expect(
    lookMatches(all, undefined, { ...q, origin: "国内" }).map((r) => r.kit.name),
  ).toEqual(["robot 国内"]);
  expect(
    lookMatches(all, undefined, { ...q, origin: "海外" }).map((r) => r.kit.name),
  ).toEqual(["robot 海外"]);
});
