// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useVisit } from "@/features/feed/useVisit";
import { visitsFor } from "@/lib/discovery";
import { clearSearches, KIT_FIRST_PAGE_KEY, searchGeneration, setSearchSaving } from "@/lib/searchPrivacy";
import { exposurePenalty, readExposure, recordExposure, startRound } from "@/lib/kitExposure";

const auth = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: { onChange: () => () => {} } }),
  sessionUserId: () => auth.id,
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  auth.id = null;
  localStorage.clear();
  sessionStorage.clear();
});

it("前台三秒记一次，十五秒加深，回访和主动查价更强，切换账号不串写", () => {
  vi.useFakeTimers();
  const mount = (id: string) => renderHook(() => useVisit(id, [id]));
  const first = mount("kit:a");
  act(() => { vi.advanceTimersByTime(2999); });
  expect(visitsFor(null)).toEqual([]);
  act(() => { vi.advanceTimersByTime(1); });
  expect(visitsFor(null)).toHaveLength(1);
  expect(visitsFor(null)[0].level).toBeUndefined();
  act(() => { vi.advanceTimersByTime(12000); });
  expect(visitsFor(null)[0].level).toBe(2);
  first.unmount();
  const again = mount("kit:a");
  act(() => { vi.advanceTimersByTime(3000); });
  expect(visitsFor(null)).toHaveLength(1);
  expect(visitsFor(null)[0].level).toBe(3);
  again.unmount();
  const price = mount("kit:b");
  act(() => { price.result.current(); vi.advanceTimersByTime(3000); });
  expect(visitsFor(null)[0]).toMatchObject({ id: "kit:b", level: 3 });
  price.unmount();
  mount("kit:c");
  auth.id = "next";
  act(() => { vi.advanceTimersByTime(15000); });
  expect(visitsFor(null)).toHaveLength(2);
  expect(visitsFor("next")).toEqual([]);
});

it("清空之后未到期的定时器和价格操作均不能恢复浏览记录", () => {
  vi.useFakeTimers();
  const hook = renderHook(() => useVisit("kit:a", ["kit:a"]));
  clearSearches();
  act(() => { vi.advanceTimersByTime(15000); hook.result.current(); });
  expect(visitsFor(null)).toEqual([]);
});

it("旧首批只参与一次轮换，加载但没有进入视口的型号不计入历史曝光", () => {
  sessionStorage.setItem(KIT_FIRST_PAGE_KEY + "a", '["old"]');
  expect(readExposure("a")).toEqual({ first: ["old"], rounds: [] });
  startRound("a", 1, ["1", "2"], searchGeneration);
  recordExposure("a", 1, ["1", "1"], searchGeneration);
  startRound("a", 1, ["2"], searchGeneration);
  expect(readExposure("a")).toEqual({ first: ["1", "2"], rounds: [{ seed: 1, seen: ["1"] }] });
  expect(readExposure("b")).toEqual({ first: [], rounds: [] });
  expect(exposurePenalty(readExposure("a")).has("2")).toBe(false);
});

it("轮换只保留四轮，重复曝光累积有上限，旧页面回调不串轮", () => {
  for (let i = 1; i <= 5; i++) {
    startRound("a", i, [String(i)], searchGeneration);
    recordExposure("a", i, [String(i), "all"], searchGeneration);
    recordExposure("a", i - 1, ["late"], searchGeneration);
  }
  const penalty = exposurePenalty(readExposure("a"));
  expect(penalty.has("1")).toBe(false);
  expect(penalty.has("late")).toBe(false);
  expect(penalty.get("all")).toBe(1.5);
  expect(penalty.get("5")).toBe(2 * penalty.get("4")!);
  recordExposure("a", 5, Array.from({ length: 200 }, (_, i) => String(i)), searchGeneration);
  expect(readExposure("a").rounds[0].seen).toHaveLength(90);
});

it("暂停或清空会撤销全部账号的曝光，旧异步回调不能重建记录", () => {
  const generation = searchGeneration;
  for (const owner of ["a", "guest"]) startRound(owner, 1, ["x"], generation);
  setSearchSaving(false);
  startRound("a", 2, ["x"], searchGeneration);
  expect(sessionStorage.length).toBe(0);
  setSearchSaving(true);
  startRound("a", 2, ["x"], generation);
  expect(sessionStorage.length).toBe(0);
  startRound("a", 2, ["x"], searchGeneration);
  clearSearches();
  recordExposure("a", 2, ["x"], generation);
  expect(sessionStorage.length).toBe(0);
  sessionStorage.setItem(KIT_FIRST_PAGE_KEY + "a", "{");
  expect(readExposure("a")).toEqual({ first: [], rounds: [] });
});
