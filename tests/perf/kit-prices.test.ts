// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLatestPrices } from "@/features/kits/KitPrices";
import { currentHour } from "@/lib/kitPrices";
import type { Kit } from "@/lib/types";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({
    filter: (_: string, { id }: { id: string }) => id,
    collection: () => ({ getFullList: list }),
  }),
}));
afterEach(() => { cleanup(); list.mockReset(); vi.useRealTimers(); });

const kits = Array.from({ length: 300 }, (_, i) => ({ id: "kit" + i, name: String(i) }));
const quote = (kit: string) => ({ kit, hour: currentHour(), jd: 1234 });

it("连续追加十页只查询新增型号，换列表和跨日重新取价", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T15:59:58Z"));
  list.mockImplementation(async ({ filter }) => [...filter.matchAll(/kit\d+/g)].map(([id]) => quote(id)));
  const { result, rerender } = renderHook((rows: Kit[]) => useLatestPrices(rows), { initialProps: [] as Kit[] });
  for (let page = 1; page <= 10; page++) {
    await act(async () => rerender(kits.slice(0, page * 30)));
  }
  expect(Object.keys(result.current)).toHaveLength(300);
  expect.soft(list).toHaveBeenCalledTimes(10);
  expect.soft(list.mock.calls.flatMap(([{ filter }]) => filter.match(/kit\d+/g))).toHaveLength(300);
  await act(async () => rerender(kits.slice(50, 52)));
  expect(Object.keys(result.current)).toEqual(["kit50", "kit51"]);
  list.mockResolvedValue([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
  expect(result.current).toEqual({});
});

it("旧查询晚到不覆盖新列表，续页失败保留前页报价并允许下次补查", async () => {
  let resolve!: (rows: unknown[]) => void;
  list.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const { result, rerender } = renderHook((rows: Kit[]) => useLatestPrices(rows), { initialProps: [kits[0]] });
  list.mockResolvedValueOnce([quote("kit1")]);
  await act(async () => rerender([kits[1]]));
  await act(async () => resolve([quote("kit0")]));
  expect(Object.keys(result.current)).toEqual(["kit1"]);
  list.mockRejectedValueOnce(Error("离线"));
  await act(async () => rerender(kits.slice(1, 3)));
  expect(Object.keys(result.current)).toEqual(["kit1"]);
  list.mockResolvedValueOnce([quote("kit2"), quote("kit3")]);
  await act(async () => rerender(kits.slice(1, 4)));
  expect(Object.keys(result.current)).toEqual(["kit1", "kit2", "kit3"]);
});
