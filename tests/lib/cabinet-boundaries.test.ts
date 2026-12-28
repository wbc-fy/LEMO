// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cabinetKitReferences, getOwnedModelsByIds, getOwnedModelsPage,
  listModTagsByRow, syncOwnedModTags,
} from "@/lib/api/cabinet";
import { storageKeys } from "@/lib/config";

const db = vi.hoisted(() => ({
  boot: vi.fn(), member: vi.fn(), visitor: vi.fn(), full: vi.fn(),
  create: vi.fn(), remove: vi.fn(),
}));

vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), apiConfig: { backend: "pocketbase" },
}));
vi.mock("@/lib/pocketbase", async original => ({
  ...await original<typeof import("@/lib/pocketbase")>(),
  sessionUserId: () => "alice", isDemoSession: () => false,
  pb: () => ({ collection: () => ({
    getList: db.member, getFullList: db.full, create: db.create, delete: db.remove,
  }) }),
  pbPublic: () => ({ collection: () => ({ getList: db.visitor }) }),
}));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(),
  remoteBoot: db.boot, demoLocal: () => false,
}));

beforeEach(() => {
  vi.resetAllMocks();
  db.boot.mockResolvedValue(true);
});
afterEach(() => localStorage.clear());

it("本人展柜使用当前会话，访问其他玩家和回退旧筛选时始终匿名", async () => {
  const empty = { items: [], page: 3, perPage: 12, totalItems: 25 };
  db.member.mockResolvedValueOnce(empty);
  db.visitor.mockRejectedValueOnce({ status: 400 }).mockResolvedValueOnce(empty);
  await getOwnedModelsPage("alice", 3, 12);
  expect(await getOwnedModelsPage("bob", 3, 12, { q: "机体" })).toMatchObject({
    page: 3, totalItems: 25, totalPages: 3, paged: true,
  });
  expect(db.member).toHaveBeenCalledTimes(1);
  expect(db.visitor).toHaveBeenCalledTimes(2);
  const [first, legacy] = db.visitor.mock.calls.map(call => call[2]);
  expect(first.filter).toContain("productLine");
  expect(legacy.filter).toContain('ownerId="bob"');
  expect(legacy.filter).not.toContain("productLine");
  expect(legacy.requestKey).not.toBe(first.requestKey);
});

it("收藏集断网回落只展示已引用且可公开的本机藏品", async () => {
  db.boot.mockResolvedValue(false);
  const base = { ownerId: "alice", isPublic: true };
  localStorage.setItem(storageKeys.addedModels, JSON.stringify([
    { ...base, id: "included" }, { ...base, id: "other" },
    { ...base, id: "private", isPublic: false }, { ...base, id: "review", reviewKey: "pending" },
    { ...base, id: "foreign", ownerId: "bob" },
  ]));
  const rows = await getOwnedModelsByIds("alice", ["included", "private", "review", "foreign"]);
  expect(rows.map(r => r.id)).toEqual(["included"]);
  expect(db.full).not.toHaveBeenCalled();
});

it("市场查询不合入同一浏览器内其他账号的本机副本", async () => {
  localStorage.setItem(storageKeys.addedModels, JSON.stringify([{ ownerId: "bob", id: "private", kitId: "x" }]));
  db.full.mockResolvedValue([{ id: "public", kitId: "y" }]);
  expect(await cabinetKitReferences("bob")).toEqual([{ id: "public", kitId: "y" }]);
  expect(db.full).toHaveBeenCalledWith(expect.objectContaining({ fields: "id,legacyId,kitId" }));
});

const tags = Array.from({ length: 201 }, (_, i) => ({ id: "t" + i, modPartId: "part" + i }));

it("改件标签对账读取全部页，第二页仍限定同一件藏品", async () => {
  db.member.mockResolvedValueOnce({ items: tags.slice(0, 200) }).mockResolvedValueOnce({ items: tags.slice(200) });
  const result = await listModTagsByRow("model", true);
  expect(result.at(-1)?.modPartId).toBe("part200");
  expect(db.member).toHaveBeenLastCalledWith(2, 200, expect.objectContaining({ filter: 'ownedModelId="model"' }));
});

it("后续页读取失败，现有标签不被部分结果覆盖", async () => {
  db.member.mockResolvedValueOnce({ items: [{ id: "model", legacyId: "old", ownerId: "alice" }] })
    .mockResolvedValueOnce({ items: tags.slice(0, 200) }).mockRejectedValueOnce(new Error("断网"));
  expect(await syncOwnedModTags("old", ["new"], "", "alice")).toBe(false);
  expect(db.member).toHaveBeenCalledTimes(3);
  expect(db.remove).not.toHaveBeenCalled();
  expect(db.create).not.toHaveBeenCalled();
});
