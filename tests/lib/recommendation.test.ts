import { runAgent } from "../../src/lib/agent/orchestrator";
import {
  plannedProvider,
  renderKitNames,
} from "../../src/lib/knowledge/catalog-planner";
import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import { it, expect, vi } from "vitest";
import {
  lookMatches,
  preferenceEvidence,
} from "../../src/lib/knowledge/appearance";
import { compact, type Kit } from "../../src/lib/knowledge/public-index";
const supportsPreference = (text: string, traits: string[][]) =>
  preferenceEvidence(text, traits).supported;
it("选件与厂商比较范围分开保留，不把系列极值写成局部实测", () => {
  const evidence = preferenceEvidence(
    "The thickest proportions in the series so far. Two different sized chests are included.",
    [["胸部丰满"]],
  );
  expect(evidence.matched).toEqual([]);
  expect(evidence.scope).toContain("thickest proportions");
  expect(evidence.option).toContain("two different sized chests");
});

function robot(name: string, text = ""): Kit {
  return {
    id: name,
    name,
    brand: "寿屋",
    grade: "other",
    scale: "1/144",
    productType: "拼装",
    productNo: "",
    priceJpy: null,
    sourceUrl: "",
    updated: "v1",
    search: compact(name),
    text: name + " " + text,
  };
}

it("提名和厂商短语在热门候选外独立召回，不计直接命中，也不越过硬过滤", () => {
  const list = Array.from({ length: 25 }, (_, i) =>
    robot("robot " + i, "巨剑"),
  );
  const selected = robot("robot Alpha-Delta", "白色");
  const other = robot("robot Beta");
  const feed = new Map([
    [
      "#" + compact(other.name),
      "The largest weapon in the series so far. Includes a wide blade.",
    ],
  ]);
  const query = {
    kind: "机甲" as const,
    traits: [["巨剑"]],
    proposals: ["alpha delta"],
    clues: ["wide blade"],
  };
  const find = (override = {}) =>
    lookMatches([...list, selected, other], feed, { ...query, ...override });
  const rows = find();
  expect(rows.find((r) => r.kit === selected)).toMatchObject({
    nominated: true,
    coverage: 0,
    hits: [],
  });
  expect(rows.find((r) => r.kit === other)).toMatchObject({
    comparison: true,
    coverage: 0,
  });
  expect(rows.find((r) => r.kit === other)?.preview).toContain("wide blade");
  for (const extra of [
    { exclude: ["白色"] },
    { must: ["巨剑"] },
    { productType: "成品" },
    { scale: "1/100" },
  ])
    expect(find(extra).some((r) => r.kit === selected)).toBe(false);
});

it("引用只认复核到的偏好和对应尺寸选件，排除否定、整体体型和可动", () => {
  const pref = [["奶子最大"]];
  expect(
    supportsPreference(
      "高挑 长腿 丰满 The chest has articulation features.",
      pref,
    ),
  ).toBe(false);
  expect(
    supportsPreference(
      "Two different sized chests are included for user preference.",
      pref,
    ),
  ).toBe(true);
  expect(supportsPreference("without wings", [["翅膀"]])).toBe(false);
  expect(supportsPreference("多图一致：机械翼", [["机械翼"]])).toBe(true);
  expect(supportsPreference("档案来源 巨剑 · 规格出处 巨剑", [["巨剑"]])).toBe(
    false,
  );
});

it("同一引用后重复的简称只显示一次", () => {
  const title = "FRAME ARMS GIRL KAGUTSUCHI-OTSU FENCER";
  expect(
    renderKitNames("【款1】辉锤·乙〈白兵战规格〉[S1] 有选件", [
      { title, marker: "S1", sourceId: "kits/123456789012345" },
    ]),
  ).toBe("机甲少女 辉锤·乙〈白兵战规格〉 [S1] 有选件");
});

it.each([true, false])(
  "提名只在同版商品页复核且正文引用后才出卡 %s",
  async (confirmed) => {
    const signal = AbortSignal.timeout(5000);
    const title = "robot Saber",
      handle = "190526073912";
    vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.startsWith("http://pb.test"))
        return Response.json({
          totalItems: 1,
          items: [
            {
              ...robot(title),
              id: "auto12345678902",
              sourceUrl: "https://kotobukiya-us.com/products/" + handle,
            },
          ],
        });
      if (url.includes("products.json"))
        return Response.json({
          products: [{ title, handle, body_html: "A new weapon" }],
        });
      return Response.json({
        title,
        handle,
        description: confirmed ? "Includes a greatsword" : "Includes a rifle",
      });
    });
    try {
      const session = catalogTools(signal);
      const plans = [
        {
          action: "search_appearance",
          args: {
            kind: "机甲",
            productType: "拼装",
            traits: [
              ["巨剑", ...Array.from({ length: 13 }, (_, i) => "synonym" + i)],
            ],
            proposals: ["Saber"],
            clues: Array.from({ length: 11 }, (_, i) => "feature" + i),
          },
        },
        { action: "compare_models", args: { keys: ["K1"], online: false } },
      ];
      const provider = plannedProvider(
        {
          async *complete() {
            yield {
              kind: "text",
              text: plans.length
                ? JSON.stringify(plans.shift())
                : "PICK=S1\n【款1】 [S1]",
            };
            yield { kind: "usage", input: 1, output: 1 };
          },
        },
        session,
      );
      for await (const e of runAgent({
        provider,
        publicTools: session.tools,
        signal,
        messages: [
          { role: "system", content: "小乐" },
          { role: "user", content: "推荐一款带巨剑的拼装机甲" },
        ],
      })) {
        if (e.type === "tool_result" && e.name === "search_appearance")
          expect(e.result).toMatchObject({
            rows: [{ coverage: 0, key: "K1" }],
          });
      }
      expect(session.citations[0]?.excerpt).toContain(
        confirmed ? "greatsword" : "rifle",
      );
      expect(session.pick).toBe(confirmed ? "S1" : "");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  },
);
