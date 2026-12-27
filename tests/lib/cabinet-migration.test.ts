// @vitest-environment happy-dom
import { beforeEach, afterEach, it, vi, expect } from "vitest";
import { remoteBoot } from "@/lib/api/core/session";
import { storageKeys, buildConfig } from "@/lib/config";

const api = vi.hoisted(()=>({owner:"alice", create:vi.fn(), getList:vi.fn(), update:vi.fn()}));
vi.mock("@/lib/pocketbase",()=>({
  isServer:()=>false, sessionUserId:()=>api.owner, ensureSession:async()=>api.owner, remoteAvailable:async()=>true,
  sessionHandle:()=>api.owner, pb:()=>({collection:()=>api}),
}));
vi.mock("@/lib/api/core/interaction-sync",()=>({observeInteractionSession:async()=>{}}));

const local = (key:string, val:unknown) => localStorage.setItem(key, JSON.stringify(val));
const rows = [{id:"a",ownerId:"alice"},{id:"b",ownerId:"alice"},{id:"c",ownerId:"bob"},{id:"d"}];
beforeEach(()=>{
  api.owner="alice";
  vi.resetAllMocks();
  api.getList.mockResolvedValue({items:[]});
  api.create.mockImplementation(async data=>({id:"row",...data}));
  local(storageKeys.addedModels,rows);
});
afterEach(()=>localStorage.clear());

it("只重试失败项，按账号隔离，保留无归属的旧数据",async()=>{
  api.create.mockRejectedValueOnce(new Error("timeout"));
  await remoteBoot(true);
  expect(api.create.mock.calls.map(([d])=>d.legacyId)).toEqual(["a","b"]);
  expect(localStorage.getItem("lemo.migrated.v1")).not.toBe("true");
  await remoteBoot(true);
  await remoteBoot(true);
  api.owner="bob";
  await remoteBoot(true);
  expect(api.create.mock.calls.map(([d])=>[d.legacyId,d.ownerId])).toEqual([["a","alice"],["b","alice"],["a","alice"],["c","bob"]]);
  expect(JSON.parse(localStorage.getItem(storageKeys.addedModels)!)).toEqual(rows);
});
it("旧完成标记不能触发历史副本重新发布", async()=>{
  local("lemo.migrated.v1",true);
  await remoteBoot(true);
  expect(api.create).not.toHaveBeenCalled();
});
it("查重期间切号时立即停手", async()=>{
  api.getList.mockImplementationOnce(async()=>{api.owner="bob";return {items:[]};});
  await remoteBoot(true);
  expect(api.create).not.toHaveBeenCalled();
});
it("已同步副本、无归属存档、草稿不自动上传，核对失败不创建",async()=>{
  local(storageKeys.addedModels,[{...rows[0],baseUpdated:"v1"},rows[1]]);
  local(storageKeys.localPosts,[{id:"draft",authorId:"alice",status:"draft"}]);
  local(buildConfig.indexStorageKey,[{modelId:"old"}]);
  api.getList.mockRejectedValueOnce(new Error("offline"));
  await remoteBoot(true);
  expect(api.create).not.toHaveBeenCalled();
  api.getList.mockResolvedValue({items:[{id:"found",ownerId:"alice",legacyId:"b"}]});
  await remoteBoot(true);
  expect(api.update).not.toHaveBeenCalled();
  expect(api.create).not.toHaveBeenCalled();
});

it("不重建墓碑和已撤回的内容，待发布帖、虚拟收藏与收藏集按原账号单独对账", async () => {
  local(storageKeys.deletedModels, ["a", "b"]);
  local(storageKeys.virtualCollectibles, [{ id: "v", ownerId: "alice" }]);
  local(storageKeys.userSets, [{ id: "s", ownerId: "alice" }]);
  local(storageKeys.localPosts, ["ok", "stale", "draft", "copy"].map(id => ({
    authorId: "alice", id, status: id === "draft" ? "draft" : "published",
  })));
  local(storageKeys.pendingLocalPosts, ["ok", "draft", "stale"]);
  local(storageKeys.staleLocalPosts, ["stale"]);
  await remoteBoot(true);
  await remoteBoot(true);
  expect(api.create.mock.calls.map(([row]) => row.legacyId)).toEqual(["v", "s", "ok"]);
});

it("清单损坏时保留现场，不能当成首次迁移", async () => {
  localStorage.setItem("lemo.migrated.v2:alice", "{");
  expect(await remoteBoot(true)).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
  expect(localStorage.getItem("lemo.migrated.v2:alice")).toBe("{");
});
