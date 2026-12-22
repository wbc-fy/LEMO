import { createRequire } from "node:module";
import { expect, it } from "vitest";

const { publicFields, visible, changedText } = createRequire(import.meta.url)("../../backend/pb_hooks/_cabinetjournal.js");
const frame = { x: 10, y: 30, zoom: 1 };
const image = "data:image/jpeg;base64,YWJj";
function journal() {
  return {
    name: "展柜",
    intro: "展览",
    whole: ["a"],
    following: ["series"],
    virtual: ["k2"],
    favorites: ["a", "removed"],
    tributes: {
      a: { label: "入坑之作", caption: "第一次喷涂", memo: "secret" },
      removed: { label: "旧展位", caption: "secret" },
      v: { label: "未选择", caption: "secret" },
    },
    tags: { a: ["标签"], removed: ["旧标签"] },
    art: { a: { mobile: frame, wide: frame, banner: image } },
    stories: {
      a: { public: true, text: "公开故事", images: [image], note: "secret" },
      removed: { public: true, text: "deleted", images: [] },
    },
    boxes: {
      a: [
        {
          kind: "拼装",
          stage: "",
          date: "",
          channel: "secret",
          status: "display",
          memo: "secret",
          photo: image,
          price: 34,
          logs: [
            { id: "1", public: false, type: "开工", date: "", text: "secret" },
            { id: "2", public: true, type: "完工", date: "", text: "完工", memo: "secret" },
          ],
        },
      ],
    },
    albums: [
      {
        id: "group",
        title: "组合",
        intro: "",
        ids: ["removed", "v", "a"],
        published: true,
        budget: "secret",
      },
    ],
    plans: { kit: { rank: "secret", budget: "secret", pre: true } },
    goals: { series: ["secret"] },
  };
}
function app(selected: string[]) {
  const record = {
    id: "physical",
    getString: (k: string) => (k === "legacyId" ? "a" : k === "kitId" ? "kit" : "display"),
    getStringSlice: () => ["p.jpg"],
  };
  return {
    findRecordsByFilter: (table: string) =>
      table === "cabinet_stages"
        ? [{ getStringSlice: () => selected }]
        : table === "virtual_collectibles"
          ? [{ getString: () => "v" }]
          : [record],
  };
}
it("逐字段生成访客视图，重新校验展台、藏品与混合主题集", () => {
  const view = visible(app(["physical"]), "owner", publicFields(journal()));
  expect(view.tributes).toEqual({ a: { label: "入坑之作", caption: "第一次喷涂" } });
  expect(view.art.a.banner).toBe(image);
  expect(view.boxes.a).toEqual([{ logs: [{ id: "2", public: true, type: "完工", date: "", text: "完工" }] }]);
  expect(view.stories.a.images).toEqual([image]);
  expect(view.albums[0].ids).toEqual(["v", "a"]);
  expect(view.ownedKits).toEqual(["kit"]);
  expect(JSON.stringify(view)).not.toMatch(/secret|removed|deleted|price|memo|plans|goals|channel|photo/);
  expect(visible(app([]), "owner", publicFields(journal())).art).toEqual({});
});
it("未公开故事及其照片不会因镇柜之宝入选公开，拒绝非布尔公开标记和非照片内容", () => {
  const data = journal();
  data.stories.a.public = false;
  expect(publicFields(data).stories.a).toBeUndefined();
  expect(() => publicFields({ ...data, stories: { a: { ...data.stories.a, public: "false" } } })).toThrow();
  data.stories.a.images = ["https://example.invalid/pixel"];
  expect(() => publicFields(data)).toThrow();
});

it("仅送审新增或修改的公开文案，私人修改、撤下和排序不触发", () => {
  const data = journal();
  const before = publicFields(data);
  data.boxes.a[0].memo = "私人笔记";
  data.stories.a.public = false;
  data.albums.reverse();
  expect(changedText(before, publicFields(data))).toEqual([]);
  data.stories.a.public = true;
  data.stories.a.text = "修改故事";
  data.tags.a.push("新标签");
  expect(changedText(before, publicFields(data))).toEqual(["修改故事", "新标签"]);
});
