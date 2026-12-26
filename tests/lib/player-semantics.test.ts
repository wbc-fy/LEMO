import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { it, expect } from "vitest";
import {
  checkedVisualReply,
  exclusionsFor,
  unverifiedFinish,
  conceptHints,
  descendants,
  queryGroups,
  expandFilter,
} from "../../src/lib/knowledge/player-semantics";
import words from "../../src/lib/knowledge/appearance-words.json";
import graph from "../../src/lib/knowledge/player-relations.json";
import {
  lookMatches,
  focusedExcerpt,
} from "../../src/lib/knowledge/appearance";
import type { Kit } from "../../src/lib/knowledge/public-index";
import { featureWords } from "../../src/lib/knowledge/kit-chinese";
import { hobbyContext } from "../../src/lib/knowledge/hobby";
const kit = (text: string) =>
  ({
    name: "Robot",
    text,
    brand: "万代",
    productType: "拼装",
    grade: "MG",
    sourceUrl: "",
    id: text,
  }) as Kit;
const match = (
  text: string[],
  traits: string[][],
  must: string[] = [],
  exclude: string[] = [],
) =>
  lookMatches(text.map(kit), undefined, {
    kind: "机甲",
    traits,
    must,
    exclude,
  });
it("语义边引用标准概念，层级无环，标准词不被别名遮挡", () => {
  for (const edges of [graph.children, graph.related])
    for (const [parent, items] of Object.entries(edges)) {
      expect(Object.hasOwn(words, parent), parent).toBe(true);
      for (const key of items) {
        expect(Object.hasOwn(words, key), key).toBe(true);
        if (edges === graph.children)
          expect(descendants(key)).not.toContain(parent);
      }
    }
  for (const key of Object.keys(words)) expect(featureWords(key)[0]).toBe(key);
});
it("近义不重复计分，身材和局部特征分开", () => {
  expect(queryGroups([["巨乳"], ["大胸"], ["胸大"]])).toHaveLength(1);
  expect(
    match(["胸部丰满", "微胖", "胸型丰满"], [["丰满"]]).map((x) => x.coverage),
  ).toEqual([0, 0, 0]);
  expect(match(["胸部丰满", "微胖"], [["丰满"]])[0].related).toContain("微胖");
  expect(conceptHints("电镀金，不要军武风")).toEqual(
    expect.arrayContaining(["金色电镀", "军事"]),
  );
  expect(conceptHints("电镀金")).not.toContain("电镀");
});
it("金色下钻工艺，具体工艺不得反向放宽或从配色猜测", () => {
  const all = [
    "金色成型色",
    "镜面电镀金",
    "金色金属漆",
    "gold plating",
    "gold hair",
    "金色长发",
    "金色 金属感",
  ];
  expect(match(all, [["金灿灿"]]).filter((x) => x.coverage)).toHaveLength(5);
  expect(
    match(all, [["金色电镀", "gold"]], ["电镀金"]).map((r) => r.kit.text),
  ).toEqual(["镜面电镀金", "gold plating"]);
  expect(
    match(all, [["金色"]], [], ["电镀"])
      .filter((r) => r.coverage)
      .map((x) => x.kit.text),
  ).toEqual(["金色成型色", "金色金属漆", "金色 金属感"]);
  expect(expandFilter(["军绿"])).not.toContain("绿色");
});
it("关联装备只辅助排序，不能代替骑士或触发排除", () => {
  const ranked = match(["普通", "盾牌 巨剑", "knight"], [["骑士风"]]);
  expect(ranked.map((r) => r.kit.text)).toEqual([
    "knight",
    "盾牌 巨剑",
    "普通",
  ]);
  expect(ranked[1].coverage).toBe(0);
  expect(match(["盾牌"], [], [], ["骑士风"])).toHaveLength(1);
  expect(match(["非电镀", "without plating"], [], ["电镀"])).toHaveLength(0);
  expect(
    focusedExcerpt(
      "intro ".repeat(200) + "does not include cat ears",
      ["cat ears"],
      120,
    ),
  ).toContain("not include cat ears");
  expect(hobbyContext(["肉松，能罚站吗"])).toMatch(/支撑弱/);
});
it("近邻图和关联不能盖过实证或突破硬条件", () => {
  const v = { bytes: new Int8Array([1]), norm: 1 };
  const fake = { ...kit("盾牌"), pictureVectors: [v] };
  const ranked = lookMatches(
    [fake, kit("骑士")],
    undefined,
    { kind: "机甲", traits: [["骑士风"]] },
    v,
  );
  expect(ranked[0].kit.text).toBe("骑士");
  expect(ranked[1].imageRank).toBe(1);
  expect(
    lookMatches(
      [fake],
      undefined,
      { kind: "机甲", traits: [], must: ["金色电镀"] },
      v,
    ),
  ).toEqual([]);
});
it("无工艺证据不可承诺排除，具体子类不可扩大到所有工艺", () => {
  expect(unverifiedFinish(["plating", "金属漆"], "金色，非电镀")).toEqual([
    "金属漆",
  ]);
  expect(unverifiedFinish(["金色电镀"], "金色")).toEqual(["金色电镀"]);
});

it("核对要求不会污染排除条件", () => {
  expect(exclusionsFor("不要电镀，给我两款", [])).toEqual(["电镀"]);
  expect(
    exclusionsFor("不要电镀，别把金属感当成金属漆", [
      "电镀",
      "金属感",
      "金属漆",
    ]),
  ).toEqual(["电镀"]);
});

it("换款时按引用独立检查单图和多图，不篡改多款比较", () => {
  const v = new Map([
    [
      "S1",
      { title: "型号甲", visual: "多图一致：白色、金色、机械。单图线索：盾牌" },
    ],
  ]);
  expect(checkedVisualReply("甲[S1]金色只出现在单图线索。", v)).toContain(
    "多图一致：白色、金色",
  );
  expect(
    checkedVisualReply("甲[S1]白色、金色、盾牌三项都有多图支持。", v),
  ).toContain("单图线索：盾牌");
  expect(
    checkedVisualReply("甲[S1]白色、盾牌都有多图印证 [S1]。", v),
  ).toContain("单图线索：盾牌");
  const mixed = "[S1]和[S2]的盾牌均多图一致";
  expect(checkedVisualReply(mixed, v)).toBe(mixed);
});

it("首轮损坏的计划只重试一次并累计两次用量，坏计划不执行", async () => {
  const signal = AbortSignal.timeout(3000),
    session = catalogTools(signal);
  let n = 0;
  const provider = plannedProvider(
    {
      async *complete() {
        yield {
          kind: "text",
          text: n++
            ? '{"action":"search_appearance","args":{"kind":"机甲","traits":[["金色"]]}}'
            : '{"action":',
        };
        yield { kind: "usage", input: 4, output: 1 };
      },
    },
    session,
  );
  const events = [];
  for await (const e of provider.complete(
    { messages: [{ role: "user", content: "金色机甲" }], tools: session.tools },
    signal,
  ))
    events.push(e);
  expect(events.filter((e) => e.kind === "usage")).toHaveLength(2);
  expect(events.filter((e) => e.kind === "tool")).toHaveLength(1);
});

it("清空工艺限制时拒绝规划器自行加回的旧排除项，允许新需求明确排除", () => {
  const q =
    "清空上面的颜色、工艺等全部限制，换个需求。帮我选两款军武风、厚甲、独眼的机甲，给出首选。";
  expect(exclusionsFor(q, ["电镀", "plating", "涂装"])).toEqual([]);
  expect(
    exclusionsFor(q + "不要电镀，避开红色。", ["电镀", "涂装", "红色"]),
  ).toEqual(["电镀", "红色"]);
  expect(exclusionsFor("改看机甲，其他条件不变", ["电镀"])).toEqual(["电镀"]);
});

it("不把名称中出现的风格写成多图结论，保留同句其他型号的独立证据", () => {
  const v = new Map([
    [
      "S1",
      { title: "黑色骑士", visual: "多图一致：金色、重装甲。单图线索：威严" },
    ],
    ["S2", { title: "乙", visual: "多图一致：骑士风、金色" }],
  ]);
  const t = checkedVisualReply(
    "我选 [S1]，它骑士风格的多图证据更齐，[S2] 骑士风格的多图证据更强。",
    v,
  );
  expect(t).not.toContain("更齐");
  expect(t).toContain("尚无多图一致标签");
  expect(t).toContain("[S2] 骑士风格的多图证据更强");
  expect(checkedVisualReply("[S1] 金色的多图证据更齐。", v)).toBe(
    "[S1] 金色的多图证据更齐。",
  );
});
