// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addOwnedModel, saveOwnedModel, saveCollectionSet, getOwnedModelsPage, getVirtualCollectiblesPage, getCollectionSetsPage } from "@/lib/api/cabinet";
import type { CollectionSet, OwnedModel } from "@/lib/types";
import { addOrQueue } from "@/features/cabinet/offline";
import { storageKeys } from "@/lib/config";

const api = vi.hoisted(() => ({
  session: vi.fn(), boot: vi.fn(), getList: vi.fn(), update: vi.fn(), create: vi.fn(), photos: vi.fn(),
}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), apiConfig: { backend: "pocketbase" },
}));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(), remoteBoot: api.boot, demoLocal: () => false, applyPhotoEdit: api.photos,
}));
vi.mock("@/lib/pocketbase", async original => ({
  ...await original<typeof import("@/lib/pocketbase")>(), persistedUserId: api.session, sessionUserId: api.session, sessionHandle: () => "alice",
  pb: () => ({ collection: () => api }), pbPublic: () => ({ collection: () => api }),
}));

const item = { id:"same", ownerId:"alice", baseUpdated:"v1", modelName:"原名", cover:{}, isPublic:false } as OwnedModel;
const draft = { ...item, modelName:"新名" };
const rows = [{ ...item, ownerId:"bob" }, item];
const record = { id:"row", legacyId:item.id, ownerId:item.ownerId, updated:"v1", isPublic:false };
const copy = () => JSON.parse(localStorage.getItem(storageKeys.addedModels)!);
beforeEach(() => {
  vi.resetAllMocks();
  api.session.mockReturnValue("alice");
  api.boot.mockResolvedValue(true);
  api.getList.mockResolvedValue({items:[record]});
  api.update.mockResolvedValue({...record,updated:"v2"});
  localStorage.setItem(storageKeys.addedModels, JSON.stringify(rows));
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it.each(["离线", "拒绝", "超时", "冲突", "旧版冲突", "重号", "切号", "已删除"])("编辑%s保留已确认副本", async reason => {
  if (reason==="离线") api.boot.mockResolvedValue(false);
  if (reason==="拒绝") api.update.mockRejectedValue({status:400});
  if (reason==="超时") api.update.mockRejectedValue({status:503});
  if (reason==="冲突") api.update.mockRejectedValue({status:400,response:{data:{expectedUpdatedAt:{code:"cabinet_conflict"}}}});
  if (reason==="旧版冲突") api.update.mockRejectedValue({status:400,response:{message:"已在别的设备保存"}});
  if (reason==="重号") api.getList.mockResolvedValue({items:[record,{...record,id:"second"}]});
  if (reason==="切号") api.getList.mockImplementation(async()=>{api.session.mockReturnValue("bob");return {items:[record]};});
  if (reason==="已删除") api.getList.mockResolvedValue({items:[]});
  const result=saveOwnedModel(draft);
  if(reason.includes("冲突")) await expect(result).rejects.toThrow(/别的设备/);
  else await expect(result).rejects.toBeTruthy();
  expect(copy()).toEqual(rows);
  if (["离线","重号","切号","已删除"].includes(reason)) expect(api.update).not.toHaveBeenCalled();
  expect(api.create).not.toHaveBeenCalled();
});

it("编辑按本人和旧编号精确定位，只改本人的同号副本",async()=>{
  const saved=await saveOwnedModel(draft);
  expect(api.getList.mock.calls[0][2].filter).toContain('ownerId="alice" && (legacyId="same" || (legacyId="" && id="same"))');
  expect(api.update).toHaveBeenCalledWith("row",expect.anything(),expect.objectContaining({query:{expectedUpdatedAt:"v1"}}));
  expect(saved.baseUpdated).toBe("v2");
  expect(copy()).toContainEqual(rows[0]);
  expect(copy()).toContainEqual(saved);
});

it("批量默认新增也不能把服务器失败算成入柜成功", async()=>{
  api.getList.mockResolvedValue({items:[]});
  api.create.mockRejectedValue({status:503});
  await expect(addOwnedModel({...draft,id:"new",baseUpdated:undefined})).rejects.toBeTruthy();
  expect(copy()).toEqual(rows);
});
it("照片提交失败不能报告整个修改成功",async()=>{
  api.photos.mockResolvedValue(null);
  await expect(saveOwnedModel(draft,{keep:[],add:[],remove:["a"]})).rejects.toThrow(/照片/);
  expect(api.photos).toHaveBeenCalledWith("owned_models","row",expect.anything(),"photo","v2");
});
it("收藏集已在云端删除时不重建",async()=>{
  api.getList.mockResolvedValue({items:[]});
  await expect(saveCollectionSet({...item,blocks:[]} as unknown as CollectionSet)).rejects.toThrow();
  expect(api.create).not.toHaveBeenCalled();
});
it.each([getOwnedModelsPage,getVirtualCollectiblesPage,getCollectionSetsPage])("分页失败与空结果分开",async read=>{
  api.getList.mockRejectedValueOnce({status:503});
  await expect(read("alice",2)).rejects.toBeTruthy();
  api.getList.mockResolvedValueOnce({items:[],totalItems:0,page:1,perPage:24});
  await expect(read("alice",1)).resolves.toMatchObject({items:[],totalItems:0});
});

it("旧记录未填业务编号时使用实际行号，不补写编号", async () => {
  const historical = { ...record, id: "same", legacyId: "" };
  api.getList.mockResolvedValue({ items: [historical] });
  api.update.mockResolvedValue({ ...historical, updated: "v2" });
  await saveOwnedModel(draft);
  expect(api.update.mock.calls[0][0]).toBe("same");
  expect(api.update.mock.calls[0][1]).not.toHaveProperty("legacyId");
});

it("服务器已接收新增但回执丢失，重试不能把旧备注盖到新版本", async () => {
  const addedAt = "2026-01-01T00:00:00Z";
  api.getList.mockResolvedValue({ items: [{ ...record, modelName: item.modelName, addedAt, note: "云端更新", updated: "v2" }] });
  const saved = await addOwnedModel({ ...item, addedAt, note: "旧稿" });
  expect(saved.note).toBe("云端更新");
  expect(saved.baseUpdated).toBe("v2");
  expect(api.create).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
});

it.each([getOwnedModelsPage, getVirtualCollectiblesPage, getCollectionSetsPage])("正式环境无法连接时不能伪装成演示页", async read => {
  api.boot.mockResolvedValue(false);
  await expect(read("alice", 1)).rejects.toThrow("无法连接展柜");
});

const job = { item, files: [], parts: [], modNote: "", coverIndex: 0 };

it("云端不可用且队列无法落盘时，批量与单件都不能承诺补传", async () => {
  api.boot.mockResolvedValue(false);
  vi.stubGlobal("indexedDB", { open() { throw Error("存储不可用"); } });
  await expect(addOrQueue(job)).rejects.toThrow(/本机存储/);
  expect(localStorage.getItem("lemo.cabinet.outbox")).toBeNull();
  expect(copy()).toEqual(rows);
});

it("明确拒绝的新增不能转入重试队列", async () => {
  const open = vi.fn();
  vi.stubGlobal("indexedDB", { open });
  api.getList.mockResolvedValue({ items: [] });
  api.create.mockRejectedValue({ status: 403 });
  await expect(addOrQueue(job)).rejects.toMatchObject({ status: 403 });
  expect(open).not.toHaveBeenCalled();
});

it("回执到达时账号已切换，不覆盖任何一方的副本", async () => {
  api.update.mockImplementation(async () => {
    api.session.mockReturnValue("bob");
    return { ...record, updated: "v2" };
  });
  await expect(saveOwnedModel(draft)).rejects.toThrow(/账号/);
  expect(copy()).toEqual(rows);
});
