import { beforeEach, expect, it, vi } from "vitest";
import { getModPartInstances, syncOwnedModTags } from "@/lib/api/cabinet/modTags";

const db = vi.hoisted(() => ({
  boot:vi.fn(), send:vi.fn(), read:vi.fn(), add:vi.fn(), drop:vi.fn(), model:vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({sharedAccount:true}));
vi.mock("@/lib/api/core", () => ({q:JSON.stringify, remoteBoot:db.boot}));
vi.mock("@/lib/api/core/owner-record", () => ({ownerRecord:db.model}));
vi.mock("@/lib/api/core/records", () => ({listAllRows:db.read}));
vi.mock("@/lib/api/cabinet/repository", () => ({addTag:db.add,removeTag:db.drop}));
vi.mock("@/lib/pocketbase", () => ({
  toolUserId:() => "tools", sessionUserId:() => "owner", pb:() => ({authStore:{token:"session"},send:db.send}),
}));

const id = "sitefixture0001";
const key = "kit:" + id;
const part = "part:sitefixture0002";
const sync = () => syncOwnedModTags("m", [key, part], "", "owner", []);
beforeEach(() => {
  vi.resetAllMocks();
  db.boot.mockResolvedValue(true);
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

it("更换失败不回退到先增后删，也不能在重试时复活已解除的关联", async () => {
  const old = "kit:sitefixture0003";
  const before = [{id:"original",modPartId:old,note:""}];
  db.read.mockResolvedValue([{id:"original",siteRef:old}]);
  expect(await syncOwnedModTags("m",[key],"","owner",[old])).toBe(false);
  db.read.mockResolvedValue([]);
  expect(await syncOwnedModTags("m",[key],"","owner",[old],before)).toBe(false);
  db.read.mockResolvedValue([{id:"another",siteRef:old}]);
  expect(await syncOwnedModTags("m",[],"","owner",[old],before)).toBe(false);
  expect(db.add).not.toHaveBeenCalled();
  expect(db.drop).not.toHaveBeenCalled();
});

it("改件关联展品严格读取时传递故障，旧调用方保留离线空态", async () => {
  db.boot.mockResolvedValue(false);
  await expect(getModPartInstances(id,true)).rejects.toThrow("关联展品暂时无法加载");
  await expect(getModPartInstances(id)).resolves.toEqual([]);
});

it("老队列回执丢失后按现有关系幂等收敛，不清理另一台设备的关联", async () => {
  db.read.mockResolvedValue([{id:"x",siteRef:key},{id:"p",siteRef:part}]);
  expect(await syncOwnedModTags("m",[key,part],"","owner")).toBe(true);
  db.read.mockResolvedValue([{id:"x",siteRef:key},{id:"y",siteRef:"kit:sitefixture0003"}]);
  expect(await syncOwnedModTags("m",[key],"","owner")).toBe(false);
  expect(db.add).not.toHaveBeenCalled();
  expect(db.drop).not.toHaveBeenCalled();
});

it("原生改件说明在网页替换时先写后删，重试只删除已确认的旧行", async () => {
  const old = {id:"old", modPartId:"", note:"原生说明"};
  const next = {id:"new", modPartId:"", note:"网页说明"};
  const replace = () => syncOwnedModTags("m",[],next.note,"owner",[],[old]);
  db.read.mockResolvedValue([old]);
  db.drop.mockRejectedValueOnce(Error("断网"));
  expect(await replace()).toBe(false);
  expect(db.add).toHaveBeenCalledBefore(db.drop);
  db.read.mockResolvedValue([old,next]);
  expect(await replace()).toBe(true);
  expect(db.add).toHaveBeenCalledTimes(1);
  expect(db.drop).toHaveBeenLastCalledWith("owner","old",false);
  db.read.mockResolvedValue([{...old,id:"another",note:"另一台设备"}]);
  expect(await replace()).toBe(false);
  expect(db.drop).toHaveBeenCalledTimes(2);
  expect(db.add).toHaveBeenCalledTimes(1);
});

it("旧设备多条说明不因改名合并，显式替换允许删除中断后继续", async () => {
  const old = [{id:"b",modPartId:"",note:"乙"},{id:"a",modPartId:"",note:"甲"}];
  const save = (note:string) => syncOwnedModTags("m",[],note,"owner",[],old);
  db.read.mockResolvedValue(old);
  expect(await save("甲 / 乙")).toBe(true);
  expect(db.add).not.toHaveBeenCalled();
  expect(db.drop).not.toHaveBeenCalled();
  db.read.mockResolvedValue([old[0],{id:"c",modPartId:"",note:"合并"}]);
  expect(await save("合并")).toBe(true);
  expect(db.add).not.toHaveBeenCalled();
  expect(db.drop).toHaveBeenCalledExactlyOnceWith("owner","b",false);
  db.read.mockResolvedValue([old[0],{id:"d",modPartId:"",note:"另一台"}]);
  expect(await save("")).toBe(false);
  expect(db.drop).toHaveBeenCalledTimes(1);
});
