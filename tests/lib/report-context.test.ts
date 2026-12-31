import { expect, it, vi } from "vitest";
import { withReportContextLinks } from "../../src/lib/api/reports";
import type { ReportRecord } from "../../src/lib/types";

const backend = vi.hoisted(() => ({ getList: vi.fn() }));
vi.mock("../../src/lib/api/core", () => ({ q: JSON.stringify, rk: () => "test" }));
vi.mock("../../src/lib/pocketbase", () => ({
  pb: () => ({ collection: (name: string) => {
    if (name !== "comments") throw new Error("unexpected collection");
    return backend;
  } }),
}));

it("从真实评论分辨改件和旧帖子，缺失的评论和私信没有现场链接", async () => {
  backend.getList.mockResolvedValueOnce({ items: [
    { legacyId: "site-comment", postId:"kit:sitefixture0001",targetType:"kit" },
    { legacyId: "kit-comment", postId: "kit-id", targetType: "kit" },
    { legacyId: "mod-comment", postId: "part-id", targetType: "mod_part" },
    { legacyId: "post-comment", postId: "post-id", targetType: "" },
  ] });
  const base = { reporterId: "reporter", status: "pending", reason: "ad" } as const;
  const records: ReportRecord[] = [
    { ...base, id:"site",targetKind:"comment",targetId:"site-comment",postId:"kit:sitefixture0001" },
    { ...base, id: "kit", targetKind: "comment", targetId: "kit-comment", postId: "kit-id" },
    { ...base, id: "mod", targetKind: "comment", targetId: "mod-comment", postId: "part-id" },
    { ...base, id: "post", targetKind: "comment", targetId: "post-comment", postId: "post-id" },
    { ...base, id: "missing", targetKind: "comment", targetId: "missing-comment", postId: "part-id" },
    { ...base, id: "msg", targetKind: "message", targetId: "msg-id", postId: "" },
  ];

  expect((await withReportContextLinks(records)).map((record) => record.contextHref)).toEqual([
    "/tags?type=kit&value=kit%3Asitefixture0001#lm-comments",
    "/kits/kit-id#lm-comments", "/mod-parts/part-id#lm-comments", "/posts/post-id", undefined, undefined,
  ]);
  expect(backend.getList).toHaveBeenCalledTimes(1);
});
