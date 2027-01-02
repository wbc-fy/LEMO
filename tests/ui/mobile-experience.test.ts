// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { gestureDirection, gestureReady } from "@lemo/ui/mobileGesture";
import { clearSearches, savesSearches, setSearchSaving } from "@/lib/searchPrivacy";
import { readWithRetry } from "@/lib/network";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

it("纵向滑动与斜向短划不返回，反向拖回可取消", () => {
  expect(gestureDirection(20, 120, true, false, false)).toBeNull();
  expect(gestureDirection(44, 40, true, false, false)).toBeNull();
  expect(gestureDirection(86, 6, true, false, false)).toBe("back");
  expect(gestureReady("back", 85, 10, 390)).toBe(true);
  expect(gestureReady("back", 30, 5, 390)).toBe(false);
  expect(gestureDirection(-100, 14, false, true, false)).toBe("next");
  expect(gestureReady("next", 110, 10, 390)).toBe(false);
  expect(gestureDirection(4, 102, false, true, true)).toBe("refresh");
  expect(gestureReady("refresh", 4, 60, 390)).toBe(false);
});

it("暂停搜索清除关键词与返回快照，保留用户草稿和会话", () => {
  localStorage.setItem("lemo.search.history.v1", "a");
  localStorage.setItem("lemo.modparts.search.history.v1", "b");
  sessionStorage.setItem("lemo.modparts.discovery.v3:kit", "c");
  sessionStorage.setItem("lemo.search.state.v1", "d");
  sessionStorage.setItem("lemo.kits.firstPage.guest", "[]");
  sessionStorage.setItem("draft", "keep");
  localStorage.setItem("lemo.pb.auth", "keep");
  setSearchSaving(false);
  expect(savesSearches()).toBe(false);
  expect(localStorage.getItem("lemo.search.history.v1")).toBeNull();
  expect(localStorage.getItem("lemo.modparts.search.history.v1")).toBeNull();
  expect(sessionStorage.length).toBe(1);
  expect(sessionStorage.getItem("draft")).toBe("keep");
  expect(localStorage.getItem("lemo.pb.auth")).toBe("keep");
  setSearchSaving(true);
  clearSearches();
  expect(savesSearches()).toBe(true);
});

it("网关故障只补读一次", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response("ok"));
  vi.stubGlobal("fetch", fetcher);
  const request = readWithRetry("/test");
  await vi.advanceTimersByTimeAsync(410);
  expect((await request).ok).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("写入、权限拒绝、要求等待的响应不自动重试", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 503, headers: { "Retry-After": "10" } }));
  vi.stubGlobal("fetch", fetcher);
  await readWithRetry("/write", { method: "POST" });
  await readWithRetry("/private");
  await readWithRetry("/backoff");
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("等待重试期间取消不会发起下一次请求", async () => {
  const controller = new AbortController();
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 502 }));
  vi.stubGlobal("fetch", fetcher);
  const result = readWithRetry("/read", { signal: controller.signal });
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
