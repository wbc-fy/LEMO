import { expect, it, vi } from "vitest";
import { createAccountAccess, SessionEnded } from "@lemo/auth/access";
import { createJournal } from "@lemo/cabinet/journal";
import { createPhotoUpload } from "@lemo/cabinet/photo-upload";
import { createPostPhotoTask } from "@lemo/community/post-media";
import { createJobClient } from "@lemo/mod-parts/job-client";

it("同号重新登录不会接收原会话的授权回执", async () => {
  let token = "old";
  const { accountAction } = createAccountAccess({
    token: () => token, persistedToken: () => token, sessionUserId: () => "a", persistedUserId: () => "a",
    async send<T>() { token = "new"; return {} as T; },
  });
  await expect(accountAction("a", "issue")).rejects.toBeInstanceOf(SessionEnded);
});

it("展柜日志拒绝换号后的回执和旧账号的再次读取", async () => {
  let owner = "a";
  const send = vi.fn(async () => {
    owner = "b";
    return { owner: "tools-a", version: 1, payload: "{}" };
  });
  const api = createJournal({ cabinetOwner: id => "tools-" + id, sessionUserId: () => owner, send });
  await expect(api.readJournal("a")).rejects.toThrow();
  await expect(api.readJournal("a")).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});

it("原图禁止覆盖响应交业务层确认，切号后的响应不触发重传", async () => {
  let owner = "a";
  const send = vi.fn(async () => new Response(null, { status: 409 }));
  const put = createPhotoUpload({
    activeOwner: () => owner, slow: false, fetch: send,
    requireOwner: id => { if (id !== owner) throw Error("changed"); },
  });
  const upload = () => put({ uploadUrl: "https://bucket.invalid/", fields: {}, expiresAt: 1 },
    new Blob(["a"]), new AbortController().signal, "a");
  await upload();
  expect(send).toHaveBeenCalledWith("https://bucket.invalid/", expect.objectContaining({ credentials: "omit", redirect: "error" }));
  send.mockImplementationOnce(async () => { owner = "b"; return new Response(); });
  await expect(upload()).rejects.toThrow("changed");
  expect(send).toHaveBeenCalledTimes(2);
});

it("帖子封面失败只重试封面，换号后停止原任务", async () => {
  let active = true;
  const saveCover = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue(undefined);
  const rememberSavedPost = vi.fn();
  const make = createPostPhotoTask({
    capture: () => () => active, saveCover, rememberSavedPost,
    withPhotoSelection: (post, photos) => ({ ...post, covers: [{ photo: photos[0].filename }] }),
    clearCoverSelection: covers => covers,
  });
  const upload = vi.fn(async () => ({ photos: [{ filename: "new" }] }));
  const run = make({ covers: [{ photo: "old" }] }, "row", 0, upload);
  expect(await run()).toBe(false);
  expect(await run()).toBe(true);
  active = false;
  expect(await run()).toBe(false);
  expect(saveCover).toHaveBeenCalledTimes(2);
  expect(rememberSavedPost).toHaveBeenCalledTimes(1);
  expect(upload).toHaveBeenCalledTimes(1);
});

it("改件历史、加工摘要与管理员重试均丢弃旧会话回执", async () => {
  let token = "old";
  const api = createJobClient({
    businessApi: p => p, tokenForRead: () => token, tokenNow: () => token, pbUrl: () => "",
    fetch: async () => {
      token += "x";
      return Response.json({ ok: true, jobs: [{}], summaries: [{}] });
    },
  });
  expect(await api.loadMyUploadJobs()).toBeNull();
  expect(await api.loadJobSummaries()).toBeNull();
  await expect(api.retryModJob("job")).rejects.toThrow("登录状态");
});
