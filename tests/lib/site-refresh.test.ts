// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readSiteCursor, invalidateSiteCursor, watchSite, watchSiteTopic } from "../../src/lib/api/core/site-refresh";

const state = vi.hoisted(() => ({
  owner: "a", token: "first", reads: vi.fn(), listeners: new Set<() => void>(),
}));
vi.mock("../../src/lib/pocketbase", () => ({
  sessionUserId: () => state.owner,
  pb: () => ({
    authStore: { get token() { return state.token; }, onChange(fn: () => void) {
      state.listeners.add(fn);
      return () => state.listeners.delete(fn);
    } },
    collection: () => ({ getList: state.reads }),
  }),
}));
beforeEach(() => {
  vi.useFakeTimers();
  state.owner = "a";
  state.token = "first";
  state.reads.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  state.listeners.clear();
});

it("账号切换及同账号换票立即停更，迟到的结果不可交付", async () => {
  const received = vi.fn();
  const stop = watchSite(async current => {
    await Promise.resolve();
    if (current()) received();
  });
  state.token = "second";
  state.listeners.forEach(fn => fn());
  expect(state.listeners.size).toBe(0);
  await vi.advanceTimersByTimeAsync(90000);
  expect(received).not.toHaveBeenCalled();
  stop();
});

it("徽标和提醒共享同一轮请求，首轮不提示，删除和已读不重播", async () => {
  const refresh = vi.fn(), alert = vi.fn();
  const row = { created: "2026-01-01", id: "1" };
  const next = { created: "2026-01-02", id: "2" };
  for (const item of [row, next, { ...next, read: true }, row]) {
    state.reads.mockResolvedValueOnce({ items: [item], totalItems: 1 });
  }
  const first = watchSiteTopic("private_messages", "a", refresh);
  const second = watchSiteTopic("private_messages", "a", created => { if (created) alert(); });
  await vi.advanceTimersByTimeAsync(45000 * 3);
  expect(state.reads).toHaveBeenCalledTimes(4);
  expect(refresh).toHaveBeenCalledTimes(3);
  expect(alert).toHaveBeenCalledOnce();
  first();
  second();
  expect(state.listeners.size).toBe(0);
});

it("连续失败先退避，恢复在线立即继续，退到后台停止，退出时移除监听", async () => {
  const refresh = vi.fn().mockRejectedValue(Error("offline"));
  const stop = watchSite(refresh);
  await vi.advanceTimersByTimeAsync(45000 * 5);
  expect(refresh).toHaveBeenCalledTimes(3);
  window.dispatchEvent(new Event("online"));
  expect(refresh).toHaveBeenCalledTimes(4);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(45000 * 2);
  expect(refresh).toHaveBeenCalledTimes(4);
  state.owner = "b";
  state.listeners.forEach(fn => fn());
  expect(state.listeners.size).toBe(0);
  stop();
});

it("没有网络事件也会自动恢复，成功后回到正常间隔", async () => {
  const refresh = vi.fn().mockRejectedValue(Error("busy"));
  const stop = watchSite(refresh);
  await vi.advanceTimersByTimeAsync(45000 * 5);
  expect(refresh).toHaveBeenCalledTimes(3);
  refresh.mockResolvedValue(undefined);
  await vi.advanceTimersByTimeAsync(45000 * 2);
  expect(refresh).toHaveBeenCalledTimes(5);
  stop();
});

it("已读游标只在同账号同票据的请求进行中共享，完成或写入后重读", async () => {
  const page = { items: [], totalItems: 0 };
  state.reads.mockResolvedValue(page);
  const stop = watchSiteTopic("user_prefs", "a", vi.fn());
  expect(await readSiteCursor("a")).toBe(page);
  expect(state.reads).toHaveBeenCalledTimes(1);
  const first = readSiteCursor("a");
  invalidateSiteCursor("a");
  await Promise.all([first, readSiteCursor("a")]);
  expect(state.reads).toHaveBeenCalledTimes(3);
  const previous = readSiteCursor("a");
  state.token = "renewed";
  await Promise.all([expect(previous).rejects.toThrow(), readSiteCursor("a")]);
  expect(state.reads).toHaveBeenCalledTimes(5);
  stop();
});

it("窗口重新聚焦提前补拉，连续聚焦和紧接的定时器不重复补拉", async () => {
  const refresh = vi.fn(async () => {});
  const stop = watchSite(refresh);
  await vi.advanceTimersByTimeAsync(43000);
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(1000);
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(2);
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  window.dispatchEvent(new Event("focus"));
  expect(refresh).toHaveBeenCalledTimes(2);
});
