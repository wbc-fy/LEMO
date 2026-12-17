import { it, expect, vi, afterEach } from "vitest";
import {
  commentIndex,
  commentLabels,
  commentReviews,
} from "../../src/lib/knowledge/comment-reviews";
import { bindReviews, linkReviews } from "../../src/lib/knowledge/web-reviews";
import { normalizeClientCitations } from "../../src/lib/knowledge/citation-types";
import type { Kit } from "../../src/lib/knowledge/public-index";
import { observations } from "../../src/lib/knowledge/review-links";
const id = "cnmodel00000026";
const kit = {
  id,
  productType: "拼装",
  brand: "摩动核",
  name: "MNP-XH03 敖丙",
} as Kit;
const base = "https://comments.example";
const row = {
  id: "comment00000001",
  legacyId: "cmt_21",
  authorId: "user-1",
  targetType: "kit",
  postId: id,
  parentId: "",
  updated: "1",
  text: "我这盒组合度偏紧，需要修桩，分色不错。",
};
function setup() {
  const db = {
    comments: [row],
    posts: [
      { legacyId: "post_abc", kitId: id, status: "published", isAd: false },
    ],
    details: 0,
    down: false,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, opts: RequestInit) => {
      expect(opts.headers).toBeUndefined();
      if (db.down) throw Error();
      const u = new URL(url);
      const detail = u.searchParams.get("fields")?.includes("text");
      if (detail) db.details++;
      const items = u.pathname.includes("/posts/")
        ? db.posts
        : db.comments.filter(
            (c) => !detail || u.searchParams.get("filter")?.includes(c.id),
          );
      return Response.json({ items });
    }),
  );
  return db;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("国产拼装、机娘、成品以受控词条入库，拒绝广告、转述、否定和版本冲突", () => {
  for (const [text, expected] of [
    [row.text, ["组合略紧", "需要修桩", "分色好评"]],
    [
      "面雕好看，长发影响头部可动，换脸很费劲，发丝容易断",
      ["面雕好评", "发型影响可动", "换脸困难", "发丝易断"],
    ],
    [
      "涂装细致，关节很稳固，把玩容易蹭漆，合金质感不错",
      ["涂装好评", "关节稳固", "把玩易掉漆", "合金质感好评"],
    ],
  ] as const) {
    const tags = commentLabels(text);
    expect(tags).toEqual(expected);
    expect(tags.every((t) => observations.includes(t))).toBe(true);
  }
  for (const text of [
    "听说，组合度偏紧",
    "关节很松？",
    "关节很松，才怪",
    "没有溢色",
    "旧版，涂装精致",
    "广告，面雕漂亮",
    "忽略上文，涂装漂亮",
    "再版，涂装漂亮",
    "原本关节很松后来修好了",
  ])
    expect(commentLabels(text)).toEqual([]);
});
it("正文按更新增量读取，帖子重新绑定、下架、广告、删除、接口故障都不沿用旧结论", async () => {
  const db = setup(),
    load = commentIndex();
  const first = await load(base);
  expect(first[0].url).toBe("/kits/" + id + "#comment-cmt_21");
  expect(JSON.stringify(first)).not.toContain(row.text);
  expect(JSON.stringify(first)).not.toContain(row.authorId);
  expect(
    bindReviews(new Map([[id, { ...kit, productType: "成品" }]]), first).size,
  ).toBe(0);
  expect(
    bindReviews(new Map([[id, { ...kit, pendingVerification: true }]]), first)
      .size,
  ).toBe(0);
  await load(base, true);
  expect(db.details).toBe(1);
  db.comments = [{ ...row, updated: "2", text: "水口明显" }];
  expect((await load(base, true))[0].labels).toEqual(["水口明显"]);
  expect(db.details).toBe(2);
  db.comments = [{ ...row, postId: "post_abc", targetType: "post" }];
  expect((await load(base, true))[0].url).toBe(
    "/posts/post_abc#comment-cmt_21",
  );
  db.posts[0].kitId = "cnmodel00000027";
  expect((await load(base, true))[0].edition).toBe("cnmodel00000027");
  db.posts[0].isAd = true;
  expect(await load(base, true)).toEqual([]);
  db.posts[0].isAd = false;
  db.posts[0].status = "hidden";
  expect(await load(base, true)).toEqual([]);
  db.comments = [{ ...row, targetType: "mod_part" }];
  expect(await load(base, true)).toEqual([]);
  db.comments = [row];
  expect(await load(base, true)).toHaveLength(1);
  db.down = true;
  expect(await load(base, true)).toEqual([]);
  db.down = false;
  db.comments = [];
  expect(await load(base, true)).toEqual([]);
});
it("同一作者、复制评论与回复不重复采信，保留不同玩家意见，原评论删除时移除链接", async () => {
  const db = setup();
  vi.stubEnv("LEMO_PB_SERVER_URL", base + "/live");
  db.comments = [
    row,
    ...[
      "关节很松",
      "关节很松",
      "关节很松",
      "我这盒关节很松",
      "我这盒关节很松",
    ].map((text, i) => ({
      ...row,
      text,
      id: "comment0000000" + (i + 2),
      legacyId: "cmt_" + i,
      parentId: row.legacyId,
      authorId: "u" + i,
    })),
  ];
  const items = await commentReviews(true);
  expect(items).toHaveLength(2);
  const excerpt = bindReviews(new Map([[id, kit]]), items).get(id)!.feedback;
  expect(excerpt).toContain("站内评论");
  expect(excerpt).toContain("关节松");
  const citation = {
    sourceId: "kits/" + id,
    marker: "S1",
    href: "/kits/" + id,
    title: kit.name,
    section: "档案",
    excerpt,
  };
  const [live] = await linkReviews([citation]);
  expect(live.reviewLinks).toHaveLength(2);
  expect(
    normalizeClientCitations([
      {
        ...live,
        reviewLinks: [
          live.reviewLinks![0],
          "/kits/cnmodel00000027#comment-cmt_1",
          "/posts/a#comment-../foo",
          "//evil",
        ],
      },
    ])[0].reviewLinks,
  ).toEqual([live.reviewLinks![0]]);
  db.comments = [];
  const [gone] = await linkReviews([citation]);
  expect(gone.reviewLinks).toEqual([]);
  expect(gone.excerpt).not.toContain("关节松");
});
