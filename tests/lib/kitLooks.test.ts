import { expect, it } from "vitest";
import {
  describeLook,
  nearest,
  representative,
  lookFiles,
  type Appearance,
} from "@/lib/kitLooks.server";
import { lookBoosts } from "@lemo/model-library/kitLooks";
import { decodeVector, similarity } from "@/lib/knowledge/clip";
import { resolveTags, defineTag, type Change } from "@/lib/kitTags/model";
import { orderLibrary } from "@/lib/kitDiscovery";
import { emptyWatch } from "@/lib/kitWatch";

const vector = (x: number, y: number) =>
  decodeVector(
    Buffer.concat([Buffer.from([x, y]), Buffer.alloc(510)]).toString("base64"),
  )!;
const bank = new Map([
  ["base", vector(100, 0)],
  ["near", vector(100, 40)],
  ["far", vector(0, 100)],
]);
const verified = (
  label: string,
  scope: Change["scope"] = "intrinsic",
  polarity: Change["polarity"] = "present",
) => ({ tagId: defineTag(label).tagId, scope, polarity });
const facts = [verified("白发"), verified("红瞳")];
function model(
  id: string,
  file: string,
  changes: Change[] = [],
  ai: string[][] = [],
  patch: Partial<Appearance> = {},
) {
  const tags = resolveTags(
    id,
    "one",
    ai.map((tags) => ({ tags })),
    { kit: id, edition: "one", head: "rev", payload: JSON.stringify(changes) },
  );
  return describeLook(
    {
      id,
      brand: id,
      key: "key" + id,
      files: [file],
      kind: "机娘",
      name: id,
      tags,
      ...patch,
    },
    bank,
  );
}
it("跨品牌比较排除同厂别名、错误类别和自身，优先不同厂商", () => {
  const a = model("寿屋", "base");
  const same = model("Kotobukiya", "near");
  const wrong = model("机器人", "near", [], [], { kind: "机甲" });
  const others = ["1", "2", "3"].map((id) =>
    model(id, "base", [], [], { brand: "厂家" }),
  );
  expect(
    nearest(a, [a, same, wrong, ...others, model("另一家", "near")]).map(
      (r) => r.id,
    ),
  ).toEqual(["1", "另一家", "2"]);
  expect(
    lookFiles("k", [
      "/api/kit-covers/k-a.jpg",
      "/api/kit-covers/j-a.jpg",
      "https://other/k-a.jpg",
    ]),
  ).toEqual(["k-a.jpg"]);
});
it("单图 AI 不加分，多图仅微调，否定与争议不能加分或显示为事实", () => {
  const views = [["白发"], ["白发"]];
  const a = model("a", "base", facts);
  const hit = (b: ReturnType<typeof model>) => nearest(a, [b])[0];
  const base = hit(model("b", "near"));
  expect(hit(model("b", "near", [], [["白发"]])).strength).toBe(base.strength);
  const multi = hit(model("b", "near", [], views));
  expect(multi.strength).toBeGreaterThan(base.strength);
  expect(multi.strength - base.strength).toBeLessThan(0.036);
  expect(multi.verified).toEqual([]);
  for (const p of ["absent", "unknown"] as const)
    expect(
      hit(model("b", "near", [verified("白发", "intrinsic", p)], views)),
    ).toEqual(base);
  expect(hit(model("b", "near", facts)).verified).toEqual(["白发", "红瞳"]);
  expect(hit(model("b", "far", facts, views))).toBeUndefined();
});
it("缺图只用两类已核验特征，忽略展示、替换、疑似冲突和纯风格", () => {
  const a = model("a", "", facts);
  expect(nearest(a, [model("b", "", facts)])[0]).toMatchObject({
    visual: false,
    verified: ["白发", "红瞳"],
  });
  for (const scope of [
    "alternative",
    "optional",
    "display",
    "included",
  ] as const)
    expect(
      nearest(a, [model("b", "", [verified("白发", scope), facts[1]])]),
    ).toEqual([]);
  expect(
    nearest(a, [
      model(
        "b",
        "",
        [],
        [
          ["白发", "红瞳"],
          ["白发", "红瞳"],
        ],
      ),
      model("c", "", [...facts, verified("蓝发")]),
    ]),
  ).toEqual([]);
  const style = [verified("御姐"), verified("红色")];
  expect(nearest(model("a", "", style), [model("b", "", style)])).toEqual([]);
});
it("多个视角削弱一张偏离的展示图", () => {
  const base = vector(100, 0);
  expect(
    similarity(representative([base, base, vector(0, 100)])!, base),
  ).toBeCloseTo(1);
});
it("只在默认推荐中使用本机有效关联。双方换版、图库撤回或损坏均不加分", () => {
  const rows = [
    { id: "a", lookKey: "s" },
    { id: "b", lookKey: "t" },
  ];
  const visit = {
    id: "kit:a",
    at: 0,
    keys: [],
    look: {
      source: "s",
      bank: "bank",
      matches: [{ id: "b", key: "t", strength: 1 }],
    },
  };
  const boost = lookBoosts(rows, [visit], "bank", 0);
  expect(boost.get("b")).toBeCloseTo(0.78);
  expect(lookBoosts(rows, [visit], "bank", 14 * 86400000).get("b")).toBeCloseTo(
    0.39,
  );
  expect(lookBoosts(rows, [visit], "changed", 0).size).toBe(0);
  for (const index of [0, 1])
    expect(
      lookBoosts(
        rows.map((r, i) => (i === index ? { ...r, lookKey: "new" } : r)),
        [visit],
        "bank",
        0,
      ).size,
    ).toBe(0);
  const taste = {
    seed: 1,
    watch: emptyWatch,
    owned: new Set<string>(),
    looks: boost,
  };
  expect(orderLibrary(rows, "low", taste, { a: 1, b: 2 })[0].id).toBe("a");
  expect(orderLibrary(rows, "", taste)[0].id).toBe("b");
  // 外观加分不挤掉本轮尚未展示的型号，轮换的优先级高于兴趣。
  const next = orderLibrary(rows, "", { ...taste, previous: new Set(["b"]) });
  expect(next.map((kit) => kit.id)).toEqual(["a", "b"]);
});
