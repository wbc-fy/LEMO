import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCommentEngagement,
  getCommentEngagementOne,
} from "../../src/lib/api/posts/commentReactions";

const backend = vi.hoisted(() => ({ send: vi.fn(), getList: vi.fn() }));

vi.mock("../../src/lib/api/core", () => ({ remoteBoot: async () => true, q: JSON.stringify }));
vi.mock("../../src/lib/pocketbase", () => ({
  pb: () => ({ send: backend.send, collection: () => ({ getList: backend.getList }) }),
  sessionUserId: () => null,
}));

beforeEach(() => {
  backend.send.mockReset();
  backend.getList.mockReset();
});

describe("评论互动读取结果", () => {
  it("整帖读取遇到 503 时报告失败并跳过分页，重试成功可以返回空结果", async () => {
    backend.send.mockRejectedValueOnce({ status: 503 });
    backend.send.mockResolvedValueOnce({ ok: true, counts: {}, mine: {} });

    expect(await getCommentEngagement("post-1")).toEqual({ ok: false });
    expect(await getCommentEngagement("post-1")).toEqual({ ok: true, data: {} });
    expect(backend.getList).not.toHaveBeenCalled();
  });

  it("旧后端缺少聚合路由时保留分页兼容", async () => {
    backend.send.mockRejectedValueOnce({ status: 404 });
    backend.getList.mockResolvedValueOnce({ items: [{ commentId: "comment-1", emoji: "" }] });

    expect(await getCommentEngagement("post-1")).toEqual({
      ok: true,
      data: { "comment-1": { likes: 1, liked: false, reactions: {}, mine: {} } },
    });
  });

  it("单条读取失败可以重试，服务端确认零互动时返回可清除旧计数的快照", async () => {
    backend.send.mockRejectedValueOnce({ status: 503 });
    backend.send.mockResolvedValueOnce({ ok: true, counts: {}, mine: {} });

    expect(await getCommentEngagementOne("post-1", "comment-1")).toEqual({ ok: false });
    expect(await getCommentEngagementOne("post-1", "comment-1")).toEqual({
      ok: true,
      data: { likes: 0, liked: false, reactions: {}, mine: {} },
    });
  });
});
