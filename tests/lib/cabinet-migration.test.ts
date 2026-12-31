// @vitest-environment happy-dom
import { beforeEach, afterEach, it, vi, expect } from "vitest";
import { migrateLocalData } from "@/lib/api/core/legacy-migration";
import { remoteBoot } from "@/lib/api/core/session";
import { storageKeys, buildConfig } from "@/lib/config";

const api = vi.hoisted(()=>({owner:"alice", edition:"legacy", collection:vi.fn(), create:vi.fn(), getList:vi.fn(), update:vi.fn()}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(),
  get domesticEdition() { return api.edition === "cn"; },
}));
vi.mock("@/lib/api/core/site-routing",async original=>({
  ...await original<typeof import("@/lib/api/core/site-routing")>(),
  get sharedAccount() { return api.edition === "paired"; },
}));
vi.mock("@/lib/api/cabinet/identity",()=>({
  cabinetClient:()=>({collection:api.collection}), cabinetOwner:(owner:string)=>owner,
}));
vi.mock("@/lib/pocketbase",()=>({
  isServer:()=>false, sessionUserId:()=>api.owner, ensureSession:async()=>api.owner, remoteAvailable:async()=>true,
  sessionHandle:()=>api.owner, pb:()=>({collection:api.collection}),
}));
vi.mock("@/lib/api/core/interaction-sync",()=>({observeInteractionSession:async()=>{}}));

const local = (key:string, val:unknown) => localStorage.setItem(key, JSON.stringify(val));
const rows = [{id:"a",ownerId:"alice"},{id:"b",ownerId:"alice"},{id:"c",ownerId:"bob"},{id:"d"}];
beforeEach(()=>{
  api.owner="alice";
  api.edition="legacy";
  vi.resetAllMocks();
  api.collection.mockReturnValue(api);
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
it("旧藏品按数据库升级规则转换状态，原始副本不改写", async () => {
  const source = [{ ...rows[0], status: "sealed" }, { ...rows[1], status: "building" }];
  local(storageKeys.addedModels, source);
  await remoteBoot(true);
  expect(api.create.mock.calls.map(([row]) => row.status)).toEqual(["display", "stash"]);
  expect(JSON.parse(localStorage.getItem(storageKeys.addedModels)!)).toEqual(source);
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

it("旧版不重建墓碑和已撤回的内容，待发布帖、虚拟收藏与收藏集按原账号单独对账", async () => {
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
  expect(api.collection).toHaveBeenCalledWith("posts");
  expect(api.create.mock.calls.map(([row]) => row.legacyId)).toEqual(["v", "s", "ok"]);
});

// 配对站启动不自动迁移旧数据。另直接验证迁移器被重试时也不能发帖。
async function checkBoot(edition: string) {
  expect(await remoteBoot(true)).toBe(true);
  if (edition === "paired") await migrateLocalData(api.owner);
}

it("配对站登录时不重放本机旧帖或私人藏品", async () => {
  api.edition = "paired";
  local(storageKeys.localPosts, [{ id: "p", authorId: "alice", status: "published" }]);
  local(storageKeys.pendingLocalPosts, ["p"]);
  expect(await remoteBoot(true)).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
  expect(localStorage.getItem("lemo.migrated.v2:alice")).toBeNull();
  expect(JSON.parse(localStorage.getItem(storageKeys.pendingLocalPosts)!)).toEqual(["p"]);
});

it.each(["cn", "paired"])("%s 首次启动及换号重启只迁移各自藏品，待发布帖留在原账号", async edition => {
  api.edition = edition;
  const posts = [
    { id: "p", authorId: "alice", status: "published", excerpt: "甲的待发布内容" },
    { id: "q", authorId: "bob", status: "published", excerpt: "乙的待发布内容" },
  ];
  local(storageKeys.localPosts, posts);
  local(storageKeys.pendingLocalPosts, ["p", "q"]);
  for (const owner of ["alice", "bob", "alice"]) {
    api.owner = owner;
    await checkBoot(edition);
    expect(api.collection).not.toHaveBeenCalledWith("posts");
    expect(JSON.parse(localStorage.getItem("lemo.migrated.v2:" + owner)!))
      .toEqual([owner === "alice" ? "posts:p" : "posts:q"]);
  }
  expect(api.create.mock.calls.map(([row]) => [row.legacyId, row.ownerId]))
    .toEqual([["a", "alice"], ["b", "alice"], ["c", "bob"]]);
  expect(JSON.parse(localStorage.getItem(storageKeys.localPosts)!)).toEqual(posts);
  expect(JSON.parse(localStorage.getItem(storageKeys.pendingLocalPosts)!)).toEqual(["p", "q"]);
});

it.each(["cn", "paired"])("%s 断点续传跳过帖子的查重与写入，后面的藏品失败后仍可重试", async edition => {
  api.edition = edition;
  const key = "lemo.migrated.v2:alice";
  const pending = ["posts:p", "owned_models:b"];
  local(key, pending);
  local(storageKeys.localPosts, [{ id: "p", authorId: "alice", status: "published" }]);
  local(storageKeys.pendingLocalPosts, ["p"]);
  api.create.mockRejectedValueOnce(new Error("timeout"));
  await checkBoot(edition);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(pending);
  await checkBoot(edition);
  await checkBoot(edition);
  expect(api.collection).not.toHaveBeenCalledWith("posts");
  expect(api.create.mock.calls.map(([row]) => row.legacyId)).toEqual(["b", "b"]);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(["posts:p"]);
  expect(JSON.parse(localStorage.getItem(storageKeys.pendingLocalPosts)!)).toEqual(["p"]);
});

it("清单损坏时保留现场，不能当成首次迁移", async () => {
  localStorage.setItem("lemo.migrated.v2:alice", "{");
  expect(await remoteBoot(true)).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
  expect(localStorage.getItem("lemo.migrated.v2:alice")).toBe("{");
});

it.each(["null", "false", "0", '["owned_models:a",null]'])("清单 %s 不是待迁移列表，不重放或覆盖旧数据", async raw => {
  const key = "lemo.migrated.v2:alice";
  localStorage.setItem(key, raw);
  await remoteBoot(true);
  expect(api.create).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe(raw);
});

it.each([storageKeys.deletedModels, storageKeys.pendingLocalPosts, storageKeys.staleLocalPosts])(
  "%s 损坏时保留已删除或撤回的判断依据，修复后才继续", async key => {
    local(storageKeys.deletedModels, ["a", "b"]);
    local(storageKeys.localPosts, [{ id: "removed", authorId: "alice", status: "published" }]);
    local(storageKeys.pendingLocalPosts, ["removed"]);
    local(storageKeys.staleLocalPosts, ["removed"]);
    const original = localStorage.getItem(key)!;
    local(key, null);
    expect(await remoteBoot(true)).toBe(true);
    expect(localStorage.getItem("lemo.migrated.v2:alice")).toBeNull();
    expect(localStorage.getItem(key)).toBe("null");
    expect(api.create).not.toHaveBeenCalled();
    localStorage.setItem(key, original);
    await remoteBoot(true);
    expect(localStorage.getItem("lemo.migrated.v2:alice")).toBe("[]");
    expect(api.create).not.toHaveBeenCalled();
  },
);

it("核对回执中的业务编号，不能因同账号的其他记录而移除待迁移项", async () => {
  const key = "lemo.migrated.v2:alice";
  local(storageKeys.addedModels, [rows[0]]);
  api.create.mockResolvedValueOnce({id:"unexpected",ownerId:"alice",legacyId:"wrong"});
  await remoteBoot(true);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(["owned_models:a"]);
  api.getList.mockResolvedValue({items:[{id:"received",ownerId:"alice",legacyId:"a"}]});
  await remoteBoot(true);
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual([]);
});

it("待发布帖和预拼装存档同样校验查重结果的归属与业务编号", async () => {
  local(storageKeys.addedModels, []);
  local(storageKeys.localPosts,[{id:"p",authorId:"alice",status:"published"}]);
  local(storageKeys.pendingLocalPosts,["p"]);
  local(buildConfig.indexStorageKey,[{modelId:"kit",ownerId:"alice"}]);
  api.getList.mockResolvedValueOnce({items:[{id:"post",authorId:"bob",legacyId:"p"}]})
    .mockResolvedValueOnce({items:[{id:"session",ownerId:"alice",modelId:"other"}]});
  await remoteBoot(true);
  const pending = () => JSON.parse(localStorage.getItem("lemo.migrated.v2:alice")!);
  expect(pending()).toEqual(["posts:p","build_sessions:kit"]);
  expect(api.create).not.toHaveBeenCalled();
  api.getList.mockResolvedValueOnce({items:[{id:"p",authorId:"alice",legacyId:""}]})
    .mockResolvedValueOnce({items:[{id:"session",ownerId:"alice",modelId:"kit"}]});
  await remoteBoot(true);
  expect(pending()).toEqual([]);
  expect(api.create).not.toHaveBeenCalled();
});
