import { it, expect } from "vitest";
import { dictionary, resolveTags, usable } from "../../src/lib/kitTags/model";
import { reviewed } from "../../src/lib/kitTags/review.server";
import { indexKit } from "../../src/lib/knowledge/public-index";
import { terms } from "../../src/lib/knowledge/flash-schema.mjs";
const views = [
  { image: "1", tags: ["白发", "白发", "长发"] },
  { image: "1", tags: ["白发"] },
  { image: "2", tags: ["长发", "短发"] },
];
const decision = {
  kit: "k",
  edition: "1",
  head: "checked",
  payload: JSON.stringify([
    { tagId: "hair.white", scope: "intrinsic", polarity: "absent" },
    { tagId: "hair.silver", scope: "intrinsic", polarity: "present" },
  ]),
};
it("标准 ID 不冲突且覆盖视觉词表", () => {
  expect(new Set(dictionary.map((d) => d.tagId)).size).toBe(dictionary.length);
  expect(
    terms.filter(
      (label) =>
        dictionary.find((t) => t.label === label)?.category === "legacy",
    ),
  ).toEqual([]);
});
it("同图只计一次，跨图仅提高置信，矛盾提示不自动否定", () => {
  const s = resolveTags("k", "1", views);
  expect(s.tags[0]).toMatchObject({ status: "unverified", evidenceCount: 1 });
  expect(s.tags[1]).toMatchObject({ status: "multi_view", evidenceCount: 2 });
  expect(s.conflicts).toContain("短发 / 长发");
});
it("人工否定同步清除小乐文字、搜索与多图证据，不污染原始识别，换版失效", () => {
  const base = indexKit({ id: "k", name: "模型", brand: "厂牌", updated: "1" });
  const { result, snapshot } = reviewed(
    base,
    { ...base, visual: "白发", text: "白发", search: "白发", views },
    {
      byEdition: new Map([
        ["k|" + base.tagEdition, { ...decision, edition: base.tagEdition! }],
      ]),
      version: "1",
    },
  );
  expect(result.visual).toContain("银发");
  expect(result.text + result.search).not.toContain("白发");
  expect(result.views?.flatMap((v) => v.tags)).not.toContain("白发");
  expect(snapshot.tags.filter(usable).map((t) => t.label)).not.toContain(
    "白发",
  );
  expect(views[0].tags).toContain("白发");
  expect(resolveTags("k", "2", views, decision).tags[0].status).toBe(
    "unverified",
  );
});
it("仅展示、存疑、否定均不能给推荐加分", () => {
  for (const [scope, polarity] of [
    ["display", "present"],
    ["unknown", "unknown"],
    ["unknown", "absent"],
  ]) {
    const d = {
      ...decision,
      payload: JSON.stringify([{ tagId: "hair.white", scope, polarity }]),
    };
    expect(usable(resolveTags("k", "1", views, d).tags[0])).toBe(false);
  }
});
