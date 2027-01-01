import { beforeEach, expect, it, vi } from "vitest";
import { syncOwnedModTags } from "@/lib/api/cabinet/modTags";

const db = vi.hoisted(() => ({
  send:vi.fn(), read:vi.fn(), add:vi.fn(), drop:vi.fn(), model:vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({sharedAccount:true}));
vi.mock("@/lib/api/core", () => ({q:JSON.stringify, remoteBoot:async () => true}));
vi.mock("@/lib/api/core/owner-record", () => ({ownerRecord:db.model}));
vi.mock("@/lib/api/core/records", () => ({listAllRows:db.read}));
vi.mock("@/lib/api/cabinet/repository", () => ({addTag:db.add,removeTag:db.drop}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId:() => "owner", pb:() => ({authStore:{token:"session"},send:db.send}),
}));

const id = "sitefixture0001";
const key = "kit:" + id;
const part = "part:sitefixture0002";
const sync = () => syncOwnedModTags("m", [key, part], "", "owner", []);
beforeEach(() => {
  vi.resetAllMocks();
  db.model.mockResolvedValue({id:"model"});
  db.read.mockResolvedValue([]);
  db.send.mockResolvedValue({items:[{id,title:"可见型号"}]});
});

it("主记录已保存后重试只补缺失关系，不重复新增已确认型号", async () => {
  db.add.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error("网络中断"));
  expect(await sync()).toBe(false);
  expect(db.add).toHaveBeenNthCalledWith(1,"owner","model",{siteRef:key});
  db.read.mockResolvedValue([{id:"row",siteRef:key}]);
  expect(await sync()).toBe(true);
  expect(db.add).toHaveBeenCalledTimes(3);
  expect(db.add).toHaveBeenLastCalledWith("owner","model",{siteRef:part});
  expect(db.drop).not.toHaveBeenCalled();
});

it("型号下架、其他设备设定公共型号或已有新关联时不追加关系", async () => {
  db.send.mockResolvedValueOnce({items:[]});
  expect(await sync()).toBe(false);
  db.model.mockResolvedValueOnce({id:"model",kitId:id});
  expect(await sync()).toBe(false);
  db.read.mockResolvedValueOnce([{id:"new",siteRef:"kit:sitefixture0003"}]);
  expect(await sync()).toBe(false);
  expect(db.add).not.toHaveBeenCalled();
  expect(db.drop).not.toHaveBeenCalled();
});
