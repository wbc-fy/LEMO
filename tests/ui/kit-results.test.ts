// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useKitResults } from "@/features/search/useKitResults";

const search = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/modparts/kitSearch", () => ({ KIT_PAGE_SIZE: 2, searchKits: search }));
afterEach(() => { cleanup(); search.mockReset(); });

it("换词、清空后丢弃迟到的档案结果", async () => {
  let finish!: (value: unknown) => void;
  search.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ items: [{ id: "new" }], total: 1 });
  const { result, rerender } = renderHook(q => useKitResults(q), { initialProps: "旧词" });
  const first = search.mock.calls[0][2] as AbortSignal;
  rerender("新词");
  expect(first.aborted).toBe(true);
  await waitFor(() => expect(result.current.page).toBe(1));
  await act(async () => finish({ items: [{ id: "old" }], total: 1 }));
  expect(result.current.items).toEqual([{ id: "new" }]);
  rerender("");
  expect(result.current).toMatchObject({ items: [], total: 0, loading: false, page: 0 });
  expect(search).toHaveBeenCalledTimes(2);
});

it("首屏和翻页失败均可重试，保留已有结果并按档案 id 去重", async () => {
  search.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ items: [{id:"a"},{id:"b"}], total:3 })
    .mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ items: [{id:"b"},{id:"c"}], total:3 });
  const { result } = renderHook(() => useKitResults("RG"));
  await waitFor(() => expect(result.current.error).toBe(true));
  await act(async () => result.current.next());
  expect(result.current).toMatchObject({ page: 1, more: true, error: false });
  await act(async () => result.current.next());
  expect(result.current).toMatchObject({ page: 1, error: true, items: [{id:"a"},{id:"b"}] });
  await act(async () => result.current.next());
  expect(result.current.items.map(m => m.id)).toEqual(["a", "b", "c"]);
  expect(result.current.more).toBe(false);
  expect(search.mock.calls.map(([, page]) => page)).toEqual([1, 1, 2, 2]);
  expect(search).toHaveBeenCalledWith(expect.objectContaining({keyword:"RG", catalog:true}), 1, expect.any(AbortSignal));
});
