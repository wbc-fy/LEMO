import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "../../src/lib/types";

const db = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), remoteBoot: vi.fn(), rowByLegacyId: vi.fn(),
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

import { publishPost, savePost } from "../../src/lib/api/posts/publishing";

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
    expect(db.uploadPhotoMulti).toHaveBeenNthCalledWith(2, "posts", "record-1", [file]);
  });

  it("编辑时仅封面回写失败，重试不重传或重命名图片", async () => {
    db.rowByLegacyId.mockResolvedValue({ id: "record-1" });
    db.applyPhotoEdit.mockResolvedValue({});
    db.derivePhotoList.mockReturnValue([photo]);
    db.update.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({});
    const initial = await savePost(post, { keep: [], remove: [], add: [file] }, 0);
    expect(await initial.retryPhotos?.()).toBe(true);
    expect(db.applyPhotoEdit).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenLastCalledWith("record-1", { covers: [expect.objectContaining({ photo: photo.filename })] }, { requestKey: "request" });
  });

  it.each(["draft", "pending"] as const)("已移除的 %s 记录不能通过保存重新发布", async (status) => {
    db.rowByLegacyId.mockResolvedValue(null);
    await expect(savePost({ ...post, status })).rejects.toThrow(/不存在/);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("管理列表编辑已删除的公开笔记不会重新创建", async () => {
    db.rowByLegacyId.mockResolvedValue(null);
    await expect(savePost({ ...post, status: "published" }, null, null, { requireExisting: true })).rejects.toThrow(/不存在/);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("离线有待传图片时保留表单，避免只暂存文字", async () => {
    db.remoteBoot.mockResolvedValue(false);
    await expect(publishPost(post, [file])).rejects.toThrow(/图片/);
    expect(db.storageSet).not.toHaveBeenCalled();
  });
});
