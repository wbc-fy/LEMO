import { beforeEach, expect, it, vi } from "vitest";
import { getCollectionSetsPage, getOwnedModelsPage, getVirtualCollectiblesPage } from "@/lib/api/cabinet/pages";
import { getCabinetFacets } from "@/lib/api/cabinet/repository";

const db = vi.hoisted(() => ({
  paired: true, guest: vi.fn(), member: vi.fn(), facets: vi.fn(), domestic: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({
  get sharedAccount() { return db.paired; }, collectionSide: () => "tools",
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => "site", toolUserId: () => "tools", toolOwner: () => "tools",
  toolPublic: () => ({ collection: () => ({ getList: db.guest, getFullList: db.facets }) }),
  toolPb: () => ({ collection: () => ({ getList: db.member, getFullList: db.member }) }),
  pb: () => ({ collection: () => ({ getList: db.domestic }) }),
}));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(), remoteBoot: async () => true, demoLocal: () => false,
}));

const query = {
  q: "  HKneedle ", statuses: ["display"], brands: ["限定品牌"], tags: ["限定标签"],
  sortKey: "name", sortDir: "asc" as const,
};
const model = {
  id: "one", ownerId: "owner", modelName: "模型", brand: "限定品牌", productLine: "限定标签",
  craftNote: "hkneedle", status: "display", addedAt: "2026-01-01", isPublic: true, reviewKey: "",
  cover: { gradient: ["#fff", "#fff"] },
};
const batch = (items: unknown[], page = 1, totalPages = 1) =>
  ({ items, page, perPage: 200, totalItems: items.length, totalPages });
const publicFilter = 'ownerId="owner" && isPublic=true && reviewKey=""';

beforeEach(() => {
  vi.resetAllMocks();
  db.paired = true;
});

it("首页与续页只传公开归属和白名单排序，跨页组合匹配不搜索私密备注", async () => {
  const first = batch([
    { ...model, id: "note", craftNote: "", note: "hkneedle", buildLog: ["hkneedle"] },
    { ...model, id: "tag", productLine: "" },
    { ...model, id: "brand", brand: "其他品牌" },
    { ...model, id: "status", status: "done" },
  ], 1, 3);
  const second = batch([model], 2, 3);
  const third = batch([{ ...model, id: "two" }], 3, 3);
  db.guest.mockImplementation(async (page: number) => [first, second, third][page - 1]);
  for (const page of [1, 2]) {
    const result = await getOwnedModelsPage("owner", page, 1, query, true);
    expect(result).toMatchObject({ page, perPage: 1, totalItems: 2, totalPages: 2, paged: true });
    expect(result.items.map(item => item.id)).toEqual([page === 1 ? "one" : "two"]);
  }
  for (const [, , options] of db.guest.mock.calls) {
    expect(options.filter).toBe(publicFilter);
    expect(options.sort).toBe("modelName,id");
  }
  expect(db.member).not.toHaveBeenCalled();
  expect(db.domestic).not.toHaveBeenCalled();
});

it("中间页异常不返回半页或降级发出搜索条件，重试从头读取", async () => {
  db.guest.mockResolvedValueOnce(batch([model], 1, 2)).mockRejectedValueOnce({ status: 400 })
    .mockResolvedValueOnce(batch([model]));
  const load = () => getOwnedModelsPage("owner", 1, 12, query, true);
  await expect(load()).rejects.toThrow("重试");
  expect((await load()).totalItems).toBe(1);
  expect(db.guest.mock.calls.map(([page]) => page)).toEqual([1, 2, 1]);
  expect(db.guest.mock.calls.every(([, , options]) => options.filter === publicFilter)).toBe(true);
});

it("未筛选时按原页取数；筛选项与当前国际用户同号也只读取公开归属", async () => {
  db.guest.mockResolvedValueOnce(batch([], 3, 4));
  await getOwnedModelsPage("owner", 3, 24, {}, true);
  expect(db.guest).toHaveBeenCalledWith(3, 24, expect.objectContaining({ filter: publicFilter }));
  db.facets.mockResolvedValueOnce([]);
  await getCabinetFacets("site");
  expect(db.facets).toHaveBeenCalledWith(expect.objectContaining({ filter: 'ownerId="site" && isPublic=true && reviewKey=""' }));
  expect(db.member).not.toHaveBeenCalled();
});

it("虚拟收藏名称与收藏集副标题在本机检索，关键词不进入请求", async () => {
  const virtual = { ...model, mode: "quick", modelId: "kit", completedAt: "2027-01-01" };
  const set = { ...model, title: "展品", ownerHandle: "handle", updatedAt: "2027-01-01" };
  db.guest.mockResolvedValueOnce(batch([virtual, { ...virtual, id: "v", modelName: "HKNEEDLE" }]))
    .mockResolvedValueOnce(batch([set, { ...set, id: "s", subtitle: "hkneedle" }]));
  expect((await getVirtualCollectiblesPage("owner", 1, 12, query, true)).items.map(item => item.id)).toEqual(["v"]);
  expect((await getCollectionSetsPage("handle", 1, 12, query)).items.map(item => item.id)).toEqual(["s"]);
  expect(db.guest.mock.calls.map(([, , options]) => options.filter)).toEqual([
    publicFilter, 'ownerHandle="handle" && isPublic=true && reviewKey=""',
  ]);
});

it("国内版继续由服务端按相同条件和页码分页", async () => {
  db.paired = false;
  db.domestic.mockResolvedValueOnce(batch([model], 2, 4));
  await getOwnedModelsPage("owner", 2, 24, query, true);
  const [page, size, options] = db.domestic.mock.calls[0];
  expect([page, size]).toEqual([2, 24]);
  for (const term of ["HKneedle", "限定品牌", "限定标签", "display"]) expect(options.filter).toContain(term);
  expect(db.guest).not.toHaveBeenCalled();
});
