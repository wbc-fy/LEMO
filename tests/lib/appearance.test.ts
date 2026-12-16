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
