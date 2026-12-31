// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePendingPhotos } from "@/features/publish/usePendingPhotos";
import { usePublishDraft } from "@/features/publish/usePublishDraft";
import type { Post, PostDraftSnapshot } from "@/lib/types";

const ctx = vi.hoisted(() => ({
  international: false,
  owner: "a", write: vi.fn(), save: vi.fn(), live: vi.fn(), read: vi.fn(), clear: vi.fn(), drop: vi.fn(),
  replace: vi.fn(), reset: vi.fn(), show: vi.fn(), category: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", async original => ({
  ...await original<typeof import("@/lib/api/core/site-routing")>(),
  get sharedAccount() { return ctx.international; },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: ctx.replace }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: ctx.show }) }));
vi.mock("@/lib/api/users", () => ({ getCurrentUser: async () => ({ id: ctx.owner, name: "本人" }) }));
vi.mock("@/lib/api/posts/drafts", () => ({
  postDraftOwnerId: () => ctx.owner,
  readPostDraft: ctx.read, writePostDraft: ctx.write, saveDraftPost: ctx.save,
  clearPostDraft: ctx.clear, dropServerDraft: ctx.drop, isDraftOnServer: ctx.live,
}));

const fields = { title: "标题", content: "文字", dest: "发现", category: "", coverIdx: 4, kitId: "kit", siteTags: ["标签"] };
const snapshot: PostDraftSnapshot = {
  ...fields, legacyId: "draft_a", serverDraft: false, savedAt: "2026-12-01T00:00:00.000Z",
};
function draft(editId: string | null = null) {
  return renderHook(() => usePublishDraft({
    ...fields, editId, postsReturn: null, reset: ctx.reset, setCategory: ctx.category,
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  ctx.owner = "a";
  ctx.international = false;
  ctx.write.mockReturnValue(true);
  ctx.save.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([true,false])("国际新稿等待本机与账号草稿核对，不允许先输入再被异步回填，服务器存在=%s", async live => {
  ctx.international = true;
  ctx.read.mockReturnValue({ ...snapshot, legacyId:"draft_a", serverDraft:true });
  let finish!: (value: boolean) => void;
  ctx.live.mockReturnValue(new Promise<boolean>(resolve => { finish = resolve; }));
  const { result } = draft();
  await act(() => vi.advanceTimersByTimeAsync(21000));
  expect(ctx.write).not.toHaveBeenCalled();
  expect(ctx.save).not.toHaveBeenCalled();
  expect(result.current.restoringDraft).toBe(true);
  await act(async () => finish(live));
  if (live) {
    expect(ctx.replace).toHaveBeenCalledWith("/publish?edit=draft_a");
    expect(result.current.restoringDraft).toBe(true);
    expect(ctx.reset).not.toHaveBeenCalled();
  } else {
    expect(ctx.reset).toHaveBeenCalledWith(expect.objectContaining({ title:snapshot.title }));
    expect(result.current.restoringDraft).toBe(false);
  }
});

it("本机恢复保留旧编号、封面和标签，服务器回执到达后同稿不重写", async () => {
  ctx.read.mockReturnValue(snapshot);
  const { result } = draft();
  expect(ctx.reset).toHaveBeenCalledWith(expect.objectContaining({ coverIdx: 4, kitId: "kit", siteTags: ["标签"] }));
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(ctx.write).toHaveBeenCalledWith("a", expect.objectContaining({ legacyId: "draft_a" }));
  expect(ctx.save).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(18500));
  expect(ctx.save).toHaveBeenCalledWith(expect.objectContaining({ id: "draft_a", authorId: "a", featured: false }));
  await act(() => result.current.pushServerDraft());
  expect(ctx.save).toHaveBeenCalledOnce();
  expect(result.current.shadowDraftId()).toBe("draft_a");
});

it("本机与线上版本有冲突时暂停写入，不丢弃另一标签刚保存的版本", async () => {
  ctx.read.mockReturnValue(snapshot);
  const { result } = draft(snapshot.legacyId);
  act(() => result.current.attachDraft({
    id: snapshot.legacyId, title: "云端", board: "广场", status: "draft", covers: [],
  } as unknown as Post));
  expect(result.current.hasPendingDraft()).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(21000));
  expect(ctx.write).not.toHaveBeenCalled();
  expect(ctx.save).not.toHaveBeenCalled();
  ctx.read.mockReturnValue({ ...snapshot, content: "其他设备输入" });
  act(() => result.current.onDiscardPendingSnapshot());
  expect(ctx.clear).not.toHaveBeenCalled();
  expect(result.current.hasPendingDraft()).toBe(true);
});

it("探测服务器草稿时切号，不把旧快照回填或写给新账号", async () => {
  ctx.read.mockReturnValue({ ...snapshot, serverDraft: true });
  let resolve!: (live: boolean) => void;
  ctx.live.mockReturnValue(new Promise<boolean>(done => { resolve = done; }));
  draft();
  ctx.owner = "b";
  await act(async () => { resolve(false); await vi.advanceTimersByTimeAsync(21000); });
  expect(ctx.write).not.toHaveBeenCalled();
  expect(ctx.reset).not.toHaveBeenCalled();
  expect(ctx.replace).not.toHaveBeenCalled();
  expect(ctx.save).not.toHaveBeenCalled();
});

it("发布等待在途草稿，暂停期间不复活旧稿，失败后能立即保留本机输入", async () => {
  let resolve!: () => void;
  ctx.save.mockReturnValue(new Promise(done => { resolve = () => done({ ok: true }); }));
  const { result } = draft();
  act(() => { void result.current.pushServerDraft(); });
  const pending = result.current.pauseDraft();
  expect(pending).toBeInstanceOf(Promise);
  await act(async () => { resolve(); await pending; await vi.advanceTimersByTimeAsync(21000); });
  expect(ctx.write).not.toHaveBeenCalled();
  expect(ctx.save).toHaveBeenCalledOnce();
  act(() => result.current.resumeDraft());
  expect(ctx.write).toHaveBeenCalledWith("a", expect.objectContaining({ content: fields.content }));
});

it("只重试照片，切号禁止代传，重复点击复用在途操作，成功后回到原列表", async () => {
  const finish = vi.fn();
  const busy = { current: false };
  const retry = vi.fn().mockRejectedValueOnce(Error("offline")).mockResolvedValue(true);
  const { result } = renderHook(() => usePendingPhotos("a", busy, finish));
  act(() => result.current.setPendingPhotos({
    retry, successHref: "/me/posts", savedHref: "/posts/p", pending: false, published: true,
  }));
  ctx.owner = "b";
  await act(() => result.current.retryPhotos());
  expect(retry).not.toHaveBeenCalled();
  ctx.owner = "a";
  await act(() => result.current.retryPhotos());
  expect(result.current.submitError).toContain("重试");
  expect(finish).not.toHaveBeenCalled();
  await act(async () => { await Promise.all([result.current.retryPhotos(), result.current.retryPhotos()]); });
  expect(retry).toHaveBeenCalledTimes(2);
  expect(finish).toHaveBeenCalledExactlyOnceWith("/me/posts");
});
