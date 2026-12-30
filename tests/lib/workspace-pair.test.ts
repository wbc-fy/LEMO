import { publishRow } from "@lemo/community/post-media";
import { createAccountSettings } from "@lemo/auth/access";
import { expect, it, vi } from "vitest";
import { accountDestination, communityPage, toolSearch } from "@lemo/auth/navigation";
import { partCountOf, relationKey, changes, siteLink } from "@lemo/cabinet/links";
import { linkChanges } from "@lemo/mod-parts/links";

const id = "123456789abcdef";
const rowId = "abcdefghijklmno";
it.each(["kit:", "part:"])("国内以关系行管理 %s，不把站外编号当国内编号", kind => {
  const reference = {id:rowId,siteRef:kind + id};
  const alias = relationKey(reference, false);
  expect(alias).not.toContain(id);
  expect(alias).toBe(relationKey({id:rowId,siteRef:kind+"hidden"},false));
  expect(relationKey(reference,true)).toBe(kind + id);
  expect(relationKey({id:rowId,modPartId:id},false)).toBe(id);
  expect(siteLink(kind + id)).toBe(true);
  expect(partCountOf([alias,id])).toBe(kind === "kit:" ? 1 : 2);
  const rows = [{id:rowId,modPartId:alias,note:""}];
  expect(changes(rows,[alias],"备注",[alias])).toEqual({add:[],remove:[],addNote:"备注"});
  expect(changes(rows,[],"",[alias]).remove).toEqual([rowId]);
  expect(changes(rows,[id],"",[alias])).toEqual({add:[id],remove:[rowId],addNote:""});
  expect(changes(rows,[],"仅改备注").remove).toEqual([]);
  expect(changes([{...rows[0],modPartId:kind + id}],[],"离线重放").remove).toEqual([]);
  expect(changes(rows,[],"",[]).remove).toEqual([]);
  expect(() => changes([], [alias], "", [alias])).toThrow();
});
it("国际可解除国内关联，不向本站改件目录查同号记录", () => {
  const key = relationKey({id:rowId,modPartId:id},true);
  expect(key).toBe("local:"+id);
  expect(changes([{id:rowId,modPartId:key,note:""}],["part:"+id],"",[key]))
    .toEqual({add:["part:"+id],remove:[rowId],addNote:""});
});
it("授权与原站管理跳转只从固定路径生成", () => {
  expect(accountDestination("/login")).toBe("/community");
  expect(accountDestination("/me/privacy/close")).toBe("/me/privacy/close");
  expect(accountDestination("//other.invalid")).toBeUndefined();
  expect(communityPage("/posts/abc")).toBe(true);
  expect(communityPage("/cabinet")).toBe(false);
  expect(["notes","users","models","parts"].filter(toolSearch)).toEqual(["models","parts"]);
});
it("改件反查保留已有型号，新增先去重", () => {
  expect(linkChanges([{id:"a",kitId:"keep"},{id:"b",kitId:"old"}],["new","new","keep"]))
    .toEqual({create:["new"],remove:["b"]});
});

it("授权后换号不补发旧笔记，也不接收在途回执", async () => {
  let active = true;
  const current = () => active;
  const create = vi.fn(async () => { active = false; return {id:"post",authorId:"a"}; });
  await expect(publishRow("a", async () => null, create, current)).rejects.toThrow("切换");
  await expect(publishRow("a", async () => null, create, current)).rejects.toThrow("切换");
  expect(create).toHaveBeenCalledTimes(1);
});

it("完整站账号管理拒绝把原站密码发给本站", async () => {
  const send = vi.fn();
  const api = createAccountSettings({paired:()=>true,sessionUserId:()=>"a",persistedUserId:()=>"a",
    isDemoSession:()=>false, token:()=>"sample",pbUrl:()=>"https://site.invalid",hide:send,logout:send,fetch:send});
  await expect(api.closeAccount("a","fixture")).rejects.toThrow("原站");
  await expect(api.hideProfileDetails("a")).rejects.toThrow("原站");
  expect(send).not.toHaveBeenCalled();
});
