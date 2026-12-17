// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deleteOwnedModel, getOwnedModels } from "@/lib/api/cabinet";
import { storageKeys } from "@/lib/config";

const api = vi.hoisted(() => ({
  list: vi.fn(), remove: vi.fn(), session: vi.fn(), verify: vi.fn(), boot: vi.fn(), mode: { backend: "auto" },
}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), apiConfig: api.mode,
}));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(), remoteBoot: api.boot, demoLocal: () => false,
}));
vi.mock("@/lib/pocketbase", async original => ({
  ...await original<typeof import("@/lib/pocketbase")>(), sessionUserId: api.session,
  pb: () => ({ send: api.verify, collection: () => ({ getList: api.list, delete: api.remove, getFullList: async () => [] }) }),
}));

const rows = [{ id: "same", ownerId: "alice" }, { id: "same", ownerId: "bob" }];
const remaining = () => JSON.parse(localStorage.getItem(storageKeys.addedModels)!);
beforeEach(() => {
  vi.resetAllMocks();
  api.mode.backend = "auto";
  api.session.mockReturnValue("alice");
  api.verify.mockResolvedValue({record: { id: "alice" }});
  api.boot.mockResolvedValue(true);
  api.list.mockResolvedValue({ items: [{ id: "actual" }] });
  api.remove.mockResolvedValue(true);
  localStorage.setItem(storageKeys.addedModels, JSON.stringify(rows));
});
afterEach(() => localStorage.clear());

it.each(["离线", "查询失败", "账号变更", "重号", "删除失败", "未确认"])("%s时保留本机记录，不写墓碑", async reason => {
  if (reason === "离线") api.boot.mockResolvedValue(false);
  if (reason === "查询失败") api.list.mockRejectedValue(new Error());
  if (reason === "账号变更") api.session.mockReturnValueOnce("alice").mockReturnValue("bob");
  if (reason === "重号") api.list.mockResolvedValue({items:[{id:"a"},{id:"b"}]});
  if (reason === "删除失败") api.remove.mockRejectedValue(new Error());
  if (reason === "未确认") api.remove.mockResolvedValue(false);
  await expect(deleteOwnedModel("same","alice")).rejects.toThrow();
  if (!["删除失败", "未确认"].includes(reason)) expect(api.remove).not.toHaveBeenCalled();
  expect(remaining()).toEqual(rows);
  expect(localStorage.getItem(storageKeys.deletedModels)).toBeNull();
});

it("核对归属后按真实 id 删除，只清本人的本机副本", async () => {
  await deleteOwnedModel("same", "alice");
  expect(api.list.mock.calls[0][2].filter).toContain('ownerId="alice" && (legacyId="same"');
  expect(api.remove).toHaveBeenCalledWith("actual", expect.anything());
  expect(remaining()).toEqual([rows[1]]);
  expect(localStorage.getItem(storageKeys.deletedModels)).toBeNull();
});

it("失效身份导致空列表时不清理本地记录", async () => {
  api.list.mockResolvedValue({ items: [] });
  api.verify.mockRejectedValue(new Error());
  await expect(deleteOwnedModel("same", "alice")).rejects.toThrow("无法确认当前账号");
  expect(remaining()).toEqual(rows);
});

it("已不存在的云端行可重复清理，本机旧墓碑不能隐藏真实记录", async () => {
  localStorage.setItem(storageKeys.deletedModels, '["same"]');
  expect(await getOwnedModels("alice")).toMatchObject([rows[0]]);
  api.list.mockResolvedValue({ items: [] });
  await deleteOwnedModel("same", "alice");
  await deleteOwnedModel("same", "alice");
  expect(api.remove).not.toHaveBeenCalled();
  expect(remaining()).toEqual([rows[1]]);
});

it("显式 mock 模式保留演示藏品的本机删除能力", async () => {
  api.mode.backend = "mock";
  await deleteOwnedModel("same", "alice");
  expect(api.list).not.toHaveBeenCalled();
  expect(remaining()).toEqual([rows[1]]);
  expect(localStorage.getItem(storageKeys.deletedModels)).toBe('["same"]');
});
