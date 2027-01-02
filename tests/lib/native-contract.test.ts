import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { changeBrand, editProduct } from "@/lib/collectionTags";
import { changes, noteCompatible, kitChangeForEdit, noteText } from "@lemo/cabinet/links";
import { isVersionConflict } from "@lemo/cabinet/repository";
import { cabinetData, siteRow } from "@/lib/api/cabinet/identity";
import { serializeOwnedModel } from "@/lib/api/core/serializers";
import { addItemFormSchema, ADD_ITEM_DEFAULT } from "@/lib/formSchemas";
import { uploadConfig } from "@/lib/config";
import type { OwnedModel } from "@/lib/types";

// 与 Android testDebugUnitTest 直接读取同一份输入和期望，不从 Kotlin 源码猜字段。
const fixture = JSON.parse(readFileSync("mobile/android/app/src/testDebug/resources/cabinet-contract.json", "utf8"));
const { row, site } = fixture;
vi.mock("@/lib/api/core/site-routing", async original => ({
  ...await original<typeof import("@/lib/api/core/site-routing")>(), sharedAccount: true,
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => site, toolUserId: () => row.ownerId,
  toolOwner: (id: string) => { if (id !== site) throw Error("账号已变化"); return row.ownerId; },
}));

it("网页的站点身份只在读写边界转换到原生端实际持有的工具账号", () => {
  const form = addItemFormSchema.parse({ ...ADD_ITEM_DEFAULT, name:" 星尘机甲 ", brand:"测试工坊",
    boxes:2, price:123.5, note:"仅本人可见", craftNote:"公开制作说明" });
  const model = { ...form, id:row.legacyId, ownerId:site, modelName:form.name,
    addedAt:row.addedAt, isPublic:false, cover:{gradient:["#ffffff","#000000"]} } as OwnedModel;
  const serialized = serializeOwnedModel(model);
  expect(serialized.ownerId).toBe(site);
  const remote = cabinetData(serialized);
  expect(remote).toMatchObject(row);
  expect(siteRow(remote).ownerId).toBe(site);
  expect(() => cabinetData({...serialized, ownerId:row.ownerId})).toThrow();
  expect(() => siteRow({...remote, ownerId:site})).toThrow();
  expect(uploadConfig.maxPhotos).toBe(fixture.photos);
  for (const status of fixture.statuses) expect(addItemFormSchema.parse({...form, status}).status).toBe(status);
  for (const invalid of [{boxes:100}, {status:"unknown"}, {price:-1}])
    expect(addItemFormSchema.safeParse({...form, ...invalid}).success).toBe(false);
});

it("两端对版本冲突、普通字段错误和拒绝访问使用相同分类", () => {
  for (const error of fixture.errors) expect(isVersionConflict(error)).toBe(error.conflict);
});

it("双端改件说明按同一基线创建、替换、清空及断点重试，不清理其他设备新写入的行", () => {
  const rows = (values:string[]) => values.map(note => ({id:note,note,modPartId:""}));
  for (const [before,current,desired,allowed] of fixture.notes) {
    expect(noteCompatible(rows(before),rows(current),desired)).toBe(allowed);
    if (!allowed) continue;
    const plan = changes(rows(current),[],desired);
    const result = current.filter((id:string) => !plan.remove.includes(id));
    if (plan.addNote) result.push(plan.addNote);
    expect(result).toEqual(desired ? [desired] : []);
  }
});

it("改品牌清除原型号与产品线，跨站解除只提交打开时的关系行", () => {
  const { edit, release } = fixture;
  const {expected, ...fields} = edit;
  expect(changeBrand({...release.product,name:"藏品"},edit.brand)).toMatchObject(fields);
  expect(kitChangeForEdit([{id:expected[0],modPartId:"hidden-kit:"+expected[0]}],"",[],true))
    .toEqual({expected, next:"",keep:""});
  expect(noteText([{id:"b",modPartId:"",note:"乙"},{id:"a",modPartId:"",note:"甲"}])).toBe("甲 / 乙");
});

it("已入柜名称即使恰好等于原型号名也保持，解除保留品牌，换型采用新目录", () => {
  const {existing, detached, switched} = fixture;
  expect(editProduct(existing)).toEqual(detached);
  expect(editProduct(existing, {id:switched.kitId,brand:switched.brand,name:"新型号"})).toEqual(switched);
  expect(editProduct({...existing,name:"自定义"})).toEqual({...detached,name:"自定义"});
});
