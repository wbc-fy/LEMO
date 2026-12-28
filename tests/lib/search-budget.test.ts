import { expect, it, vi } from "vitest";
import { createQuoteReader, filterCatalog, filteredPage } from "@/lib/api/kits/budget";
import { dateLabel, dayStart } from "@/lib/kitPrices";
import { listDayQuotes } from "@/lib/api/kits/prices";

vi.mock("@/lib/api/kits/search", () => ({
  KIT_PAGE_SIZE: 2,
  kitsByIds: async (ids: string[]) => ids.map(id => ({ id })),
}));
vi.mock("@/lib/api/kits/prices", () => ({ listDayQuotes: vi.fn() }));

const now = dayStart(500000) + 12;
const quote = (kit: string, jd: number, hour = now) => ({ kit, hour, jd, taobao: 0, pinduoduo: 0 });
const rows = ["a", "b", "c", "d", "e", "f", "g"].map(id => ({ id }));

it("按当日同款最低有效报价筛完再分页，丢弃缺报、过期、未来和无效报价", async () => {
  const result = filterCatalog(rows, { keyword: "", budget: { min: 10000, max: 20000 } }, [
    quote("a", 9000), quote("b", 10000), quote("c", 10000, now - 24),
    { ...quote("d", 23000), taobao: 19999 }, quote("e", 0), quote("f", 10000, now + 1), quote("g", 20000),
  ], now);
  expect(result.missing).toBe(3);
  expect(result.labels.get("d")).toBe("¥199.99 · 淘宝参考价");
  expect((await filteredPage(result, 1)).items).toEqual([{ id: "b" }, { id: "d" }]);
  expect((await filteredPage(result, 2)).items).toEqual([{ id: "g" }]);
});

it("国产只采用已登记品牌，未知品牌不推断产地", () => {
  const pool = [{ id: "a", brand: "摩动核" }, { id: "b", brand: "万代" }, { id: "c" }];
  expect(filterCatalog(pool, { keyword: "", origin: "国内" }, [], now).ids).toEqual(["a"]);
});

it("近 30 天含北京时间当天，排除未来和日期未知的型号", () => {
  const dates = [-30, -29, 0, 1].map(d => ({ id: String(d), releaseDate: dateLabel(now + 24 * d) }));
  const result = filterCatalog([...dates, ...rows], { keyword: "", recent: true }, [], now);
  expect(result.ids).toEqual(["-29", "0"]);
  expect(result.missing).toBe(0);
});

it("连续改预算共享当次读取，发生异常后重试可重新加载", async () => {
  vi.mocked(listDayQuotes).mockRejectedValueOnce(Error("暂不可用")).mockResolvedValueOnce([]);
  const read = createQuoteReader();
  const pending = read(now);
  expect(read(now)).toBe(pending);
  await expect(pending).rejects.toThrow("暂不可用");
  await expect(read(now)).resolves.toEqual([]);
  expect(listDayQuotes).toHaveBeenCalledTimes(2);
});
