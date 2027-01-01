// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useKitResults } from "@/features/search/useKitResults";
import { usePartTarget } from "@/features/search/usePartTarget";
import SearchSuggest from "@/features/search/SearchSuggest";
import { currentHour } from "@/lib/kitPrices";
import type { Kit } from "@/lib/types";

const source = vi.hoisted(() => ({
  combined: vi.fn(), publicPage: vi.fn(), hydrate: vi.fn(), publicQuotes: vi.fn(), siteQuotes: vi.fn(),
}));
vi.mock("@/lib/api/kits/search", () => ({
  combinedCandidates: source.combined, searchKits: source.publicPage, kitsByIds: source.hydrate, KIT_PAGE_SIZE: 2,
}));
vi.mock("@/lib/api/kits/prices", () => ({ listDayQuotes: source.publicQuotes, listSiteDayQuotes: source.siteQuotes }));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), apiConfig: { backend: "pocketbase" },
}));

const shared = { id: "sitefixture0001", name: "共享机甲" };
const local = { id: "kit:" + shared.id, name: "本站机甲", imageUrl: "/private.webp#lemo-review", machineCode: "RX-78-2" };
const later = { id: "kit:sitefixture0002", name: "新机甲" };
const site = [local, later];
const hints = { correction: "机甲", filters: ["MG"], related: [] };
const exact = { kind: "exact", hints, facets: [shared, local, later] };
const offer = (kit: string, jd: number) => ({ kit, jd, hour: currentHour(), taobao: 0, pinduoduo: 0 });

beforeEach(() => {
  vi.resetAllMocks();
  source.combined.mockResolvedValue(exact);
  source.publicPage.mockResolvedValue({ items: [shared], total: 1 });
  source.hydrate.mockResolvedValue([shared]);
});
afterEach(cleanup);

it("合并顺序决定联想与跨页结果，本站同号保留独立链接，撤权立即清空旧快照", async () => {
  const { result, rerender } = renderHook(({ rows }: { rows?: Kit[] }) => useKitResults("机甲", false, rows),
    { initialProps: { rows: site } as { rows?: Kit[] } });
  await waitFor(() => expect(result.current.page).toBe(1));
  expect(result.current).toMatchObject({ items: [shared, local], total: 3, more: true, hints });
  expect(source.hydrate).toHaveBeenCalledWith([shared.id], { titles: "page" });
  const view = render(createElement(SearchSuggest, { keyword: "机甲", kits: result.current.items, items: [], onPick: vi.fn() }));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBeNull();
  expect(Array.from(view.container.querySelectorAll("a"), a => a.getAttribute("href"))).toEqual([
    "/kits/" + shared.id, "/tags?type=kit&value=" + encodeURIComponent(local.id),
  ]);
  await act(async () => { result.current.next(); });
  expect(result.current.items).toEqual([shared, local, later]);
  expect(result.current.more).toBe(false);
  expect(source.combined).toHaveBeenCalledOnce();
  expect(source.hydrate).toHaveBeenCalledOnce();
  rerender({ rows: undefined });
  expect(result.current.items).toEqual([]);
  expect(result.current.hints).toBeUndefined();
  await waitFor(() => expect(result.current.items).toEqual([shared]));
});

it("预算按来源读取报价并在统一分页前过滤，失败的来源不计入缺报", async () => {
  source.publicQuotes.mockResolvedValue([offer(shared.id, 30000)]);
  source.siteQuotes.mockResolvedValue([offer(local.id, 10000)]);
  const { result, rerender } = renderHook((q: string) => useKitResults(q, false, site), { initialProps: "机甲 200元以内" });
  await waitFor(() => expect(result.current.page).toBe(1));
  expect(result.current.items).toEqual([local]);
  expect(result.current.snapshot?.labels.get(local.id)).toContain("100.00");
  expect(result.current.snapshot).toMatchObject({ missing: 1, candidates: 3, partial: false });
  source.siteQuotes.mockRejectedValueOnce(Error("暂不可用"));
  rerender("机甲 400元以内");
  await waitFor(() => expect(result.current.page).toBe(1));
  expect(result.current.items).toEqual([shared]);
  expect(result.current.snapshot).toMatchObject({ missing: 0, candidates: 1, partial: true });
  expect(source.publicQuotes).toHaveBeenCalledOnce();
});

it("共享明细失败保留授权型号，部分目录不自动锁定配件型号", async () => {
  source.hydrate.mockRejectedValue(Error("暂不可用"));
  source.combined.mockResolvedValue({ ...exact, facets: [shared, local] });
  const { result } = renderHook(() => {
    const kits = useKitResults("RX782水贴", false, site);
    return usePartTarget("RX782水贴", kits);
  });
  await waitFor(() => expect(result.current.candidates).toEqual([local]));
  expect(result.current.partial).toBe(true);
  expect(result.current.selected).toBeUndefined();
  act(() => result.current.pick(local.id));
  expect(result.current.selected).toBe(local);
});

it("机体组合词在授权目录准确匹配后按独立编号关联配件，不把配件词当成型号", async () => {
  source.combined.mockImplementation(async ({ keyword }) => ({ ...exact, facets: keyword === "RX-78-2" ? [local] : [] }));
  const { result } = renderHook(() => {
    const kits = useKitResults("RX782水贴", false, site);
    return usePartTarget("RX782水贴", kits);
  });
  await waitFor(() => expect(result.current.selected).toBe(local));
  expect(result.current.accessory).toBe("水贴");
  expect(source.combined).toHaveBeenCalledWith(expect.objectContaining({ keyword: "RX-78-2", literal: true }), site);
  expect(source.hydrate).not.toHaveBeenCalled();
});

it("图鉴恢复多页遇到共享详情失败，后续按已展示的授权快照续页",async()=>{
  const { filteredPage } = await import("@/lib/api/kits/budget");
  const rows = Array.from({length:6},(_,i)=>({...local,id:"kit:sitefixture000"+i}));
  const snapshot = { ids:[shared.id,...rows.map(k=>k.id)], partial:false };
  const load = vi.fn(async ():Promise<Kit[]> => { throw Error("共享明细失败"); });
  const initial = await filteredPage(snapshot,2,rows,load,true);
  expect(initial.items).toEqual(rows.slice(0,4));
  expect(initial.snapshot.partial).toBe(true);
  expect(initial.total).toBe(6);
  const next = await filteredPage(initial.snapshot,3,rows,load);
  expect([...initial.items,...next.items]).toEqual(rows);
  expect(load).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledWith([shared.id]);
  expect(snapshot.ids[0]).toBe(shared.id);
});
