import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "../../src/lib/types";

const db = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), delete: vi.fn(), getOne: vi.fn(), remoteBoot: vi.fn(),
  rowByLegacyId: vi.fn(), rowByLegacyIdUnique: vi.fn(),
  uploadPhotoMulti: vi.fn(), applyPhotoEdit: vi.fn(), derivePhotoList: vi.fn(), storageSet: vi.fn(),
}));

vi.mock("../../src/lib/api/core", () => ({
  ...db, rk: () => "request", serializeNewPost: (data: Post) => data, serializePost: (data: Post) => data,
}));
vi.mock("../../src/lib/pocketbase", () => ({ pb: () => ({ collection: () => db }) }));
vi.mock("../../src/lib/api/posts/local", () => ({
  getLocalPosts: () => [], markLocalPostPending: vi.fn(), unmarkLocalPostPending: vi.fn(),
}));
vi.mock("../../src/lib/utils", async (original) => ({
  ...(await original<object>()), storageSet: db.storageSet,
}));

import { deletePost, publishPost, republishDraft, savePost } from "../../src/lib/api/posts/publishing";

const post = {
  id: "local-note", title: "模型笔记", authorId: "user-1", covers: [{ gradient: ["#000", "#fff"] }],
} as Post;
const photo = { filename: "cover.png", url: "https://example.invalid/cover.png" };
const file = new File(["photo"], "cover.png", { type: "image/png" });

describe("笔记发布和保存的图片重试", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.remoteBoot.mockResolvedValue(true);
    db.create.mockResolvedValue({ id: "record-1" });
    db.update.mockResolvedValue({});
    db.storageSet.mockReturnValue(true);
  });

  it("图片失败后在已创建的同一记录补传", async () => {
    db.uploadPhotoMulti.mockResolvedValueOnce(null).mockResolvedValueOnce({ photos: [photo] });
    const initial = await publishPost(post, [file]);
    expect(initial.mode).toBe("remote");
    expect(await initial.retryPhotos?.()).toBe(true);
    expect(db.create).toHaveBeenCalledTimes(1);
    expect(db.uploadPhotoMulti).toHaveBeenNthCalledWith(2, "posts", "record-1", [file], "photo", db.uploadPhotoMulti.mock.calls[0][4]);
    expect(db.uploadPhotoMulti.mock.calls[1][4].prepared).toBe(db.uploadPhotoMulti.mock.calls[0][4].prepared);
  });

  it("一次保存照片和封面即可结束提交，不等审核或再写封面", async () => {
    db.create.mockResolvedValue({ id: "record-1", status: "pending" });
    db.uploadPhotoMulti.mockResolvedValue({ photos: [photo], cover: photo.filename });
    const saved = await publishPost(post, [file]);
    expect(saved.pending).toBe(true);
    expect(saved.retryPhotos).toBeUndefined();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("本地稿首次同步也先等待照片并展示待审状态", async () => {
    db.rowByLegacyIdUnique.mockResolvedValue(null);
    db.create.mockResolvedValue({ id: "record-1", status: "pending" });
    db.applyPhotoEdit.mockResolvedValue({ covers: [{ photo: photo.filename }] });
    db.derivePhotoList.mockReturnValue([photo]);
    const saved = await savePost(post, { keep: [], remove: [], add: [file] }, 0);
    expect(db.create).toHaveBeenCalledWith(expect.objectContaining({ hasImages: true }));
    expect(saved.pending).toBe(true);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("编辑时仅封面回写失败，重试不重传或重命名图片", async () => {
    db.rowByLegacyIdUnique.mockResolvedValue({ id: "record-1" });
    db.applyPhotoEdit.mockResolvedValue({});
    db.derivePhotoList.mockReturnValue([photo]);
    db.update.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({});
    const initial = await savePost(post, { keep: [], remove: [], add: [file] }, 0);
    expect(await initial.retryPhotos?.()).toBe(true);
    expect(db.applyPhotoEdit).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenLastCalledWith("record-1", { covers: [expect.objectContaining({ photo: photo.filename })] }, { requestKey: "request" });
  });

  it.each(["draft", "pending"] as const)("已移除的 %s 记录不能通过保存重新发布", async (status) => {
    db.rowByLegacyIdUnique.mockResolvedValue(null);
    await expect(savePost({ ...post, status })).rejects.toThrow(/不存在/);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("管理列表编辑已删除的公开笔记不会重新创建", async () => {
    db.rowByLegacyIdUnique.mockResolvedValue(null);
    await expect(savePost({ ...post, status: "published" }, null, null, { requireExisting: true })).rejects.toThrow(/不存在/);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("离线有待传图片时保留表单，避免只暂存文字", async () => {
    db.remoteBoot.mockResolvedValue(false);
    await expect(publishPost(post, [file])).rejects.toThrow(/图片/);
    expect(db.storageSet).not.toHaveBeenCalled();
  });
});

describe("重复旧 ID 的管理操作", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.remoteBoot.mockResolvedValue(true);
    db.storageSet.mockReturnValue(true);
    db.update.mockResolvedValue({});
  });

  it("写路径遇到重复 legacyId 时拒绝，不猜行", async () => {
    db.rowByLegacyIdUnique.mockRejectedValue(new Error("检测到 2 条记录共用同一旧 ID（posts / local-note），已停止操作以免误改误删。"));
    await expect(savePost(post)).rejects.toThrow(/共用同一旧 ID/);
    expect(db.update).not.toHaveBeenCalled();
    expect(db.create).not.toHaveBeenCalled();
  });

  it("删除优先使用列表带上的真实行 id", async () => {
    await deletePost("local-note", { rowId: "record-b" });
    expect(db.delete).toHaveBeenCalledWith("record-b");
    expect(db.rowByLegacyIdUnique).not.toHaveBeenCalled();
  });

  it("重新审核同样按真实行 id 定位", async () => {
    db.getOne.mockResolvedValue({ id: "record-b", status: "draft" });
    db.update.mockResolvedValue({ status: "pending", updated: "2026-12-05 00:00:00.000Z" });
    const res = await republishDraft("local-note", { rowId: "record-b" });
    expect(res.ok).toBe(true);
    expect(db.getOne).toHaveBeenCalledWith("record-b", { requestKey: "request" });
    expect(db.update).toHaveBeenCalledWith("record-b", { status: "pending" }, { requestKey: "request" });
  });
});
