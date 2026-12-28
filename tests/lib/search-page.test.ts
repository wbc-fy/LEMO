import { describe, expect, it, vi } from "vitest";
import { searchPage } from "../../src/lib/api/searchPage";

const filter = "published=true";

// 只模拟各段按页读取。相同条件的补读仍取同一段，原始查询故意按相反顺序返回。
function fixture(failNext?: Error) {
  const tiers = [[1], [2], [3, 4, 5, 6, 7, 8, 9], [10, 11]];
  const raw = tiers.flat().reverse();
  const byFilter = new Map<string, number[]>();
  async function read(where: string, page: number, size: number) {
    if (where !== filter && !byFilter.has(where)) byFilter.set(where, tiers[byFilter.size]);
    const rows = where === filter ? raw : byFilter.get(where)!;
    if (failNext && rows === tiers[2] && page === 2) throw failNext;
    return { items: rows.slice((page - 1) * size, page * size), totalItems: rows.length };
  }
  return (page: number) => searchPage(filter, "手型", page, 4, read, items => items);
}

describe("搜索按匹配程度分段分页", () => {
  it("首尾页跨段，第二页从段内偏移两条处补读相邻页，全程不重不漏", async () => {
    const load = fixture();
    const first = await load(1);
    const second = await load(2);
    const last = await load(3);
    expect(first.items).toEqual([1, 2, 3, 4]);
    expect(second.items).toEqual([5, 6, 7, 8]);
    expect(last).toEqual({ items: [9, 10, 11], page: 3, perPage: 4, totalItems: 11, totalPages: 3 });
    expect((await load(4)).items).toEqual([]);
  });

  it("单页仅请求一次，按传入的规则排序", async () => {
    const read = vi.fn(async () => ({ items: [2, 1], totalItems: 2 }));
    const result = await searchPage(filter, "手型", 1, 4, read, items => items.reverse());
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.items).toEqual([1, 2]);
  });

  it("补读相邻页失败时上抛原异常，避免返回缺项的结果", async () => {
    const failure = new Error("补读失败");
    await expect(fixture(failure)(2)).rejects.toBe(failure);
  });
});
