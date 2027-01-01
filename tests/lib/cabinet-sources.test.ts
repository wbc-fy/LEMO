// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import CollectionTagPicker from "@/features/cabinet/CollectionTagPicker";
import { Picker } from "@/features/modparts/KitSelector";
import { ADD_ITEM_DEFAULT, addItemFormSchema } from "@/lib/formSchemas";
import { unmappedParts } from "@/features/cabinet/offline/upload";
import type { Pending } from "@/features/cabinet/offline/store";

const f = vi.hoisted(() => ({
  kit: { id:"kit:sitefixture0001", name:"合成限定型号", brand:"演示", grade:"HG", jan:"4901234567894", machineCode:"RX-78-2" },
  other: { id:"kit:sitefixture0002", name:"其他型号", brand:"其他", grade:"MG" },
  save: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", async base => ({
  ...await base<typeof import("@/lib/api/core/site-routing")>(), sharedAccount:true,
}));
vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => ({ user:{id:"test"} }) }));
vi.mock("@/features/cabinet/CollectionTagLinks", () => ({ useTagNames: () => ({}) }));
vi.mock("@/lib/api/cabinet/modTags", async base => ({
  ...await base<typeof import("@/lib/api/cabinet/modTags")>(),
  createSiteCatalogReader: () => async () => [f.kit, f.other],
  siteKitBatch: async () => [{...f.kit, title:f.kit.name}],
}));
vi.mock("@/lib/pocketbase", async base => ({
  ...await base<typeof import("@/lib/pocketbase")>(), sessionUserId: () => "test",
  pb: () => ({ authStore:{onChange: () => () => {}} }),
}));
vi.mock("@/lib/api/core/site-refresh", () => ({
  watchSite: (load: (current: () => boolean) => Promise<void>) => {
    let active = true;
    void load(() => active);
    return () => { active = false; };
  },
}));

afterEach(() => { cleanup(); localStorage.clear(); f.save.mockClear(); });

const initial = { name:"用户自填", brand:"", productLine:"", kitId:"", modPartIds:["part:sitefixture0002"], marketPartIds:["market"] };
it("最近使用的本站型号只写关系，保留名称、改件、市场选品", async () => {
  localStorage.setItem("lemo.kit.recents.test", JSON.stringify([f.kit.id]));
  render(createElement(CollectionTagPicker, { library:{owned:new Set<string>()}, initial, allowParts:true, onSave:f.save, cancel:vi.fn() }));
  fireEvent.click(screen.getByLabelText("筛选条件"));
  fireEvent.click(screen.getByText("最近使用"));
  fireEvent.click(await screen.findByText(f.kit.name));
  expect(f.save).toHaveBeenCalledWith({ ...initial, modPartIds:[...initial.modPartIds,f.kit.id] });
});

it.each([true,false])("完整选择与快捷选择共用条码、组合搜索和筛选（完整 %s）", async full => {
  if (full) {
    render(createElement(CollectionTagPicker, { library:{owned:new Set<string>()}, initial, allowParts:true, onSave:f.save, cancel:vi.fn() }));
  } else render(createElement(Picker, { owned:new Set<string>(), allowSiteKits:true, value:[], onChange:f.save }));
  fireEvent.click(screen.getByText("本站型号"));
  await screen.findByText(f.other.name);
  const input = screen.getByLabelText("搜索机体");
  for (const value of [f.kit.jan, "HG RX-78-2"]) {
    fireEvent.change(input, {target:{value}});
    expect(screen.getByText(f.kit.name)).toBeTruthy();
    expect(screen.queryByText(f.other.name)).toBeNull();
  }
  fireEvent.click(screen.getByLabelText("筛选条件"));
  fireEvent.change(screen.getByLabelText("品牌"), {target:{value:"其他"}});
  expect(screen.queryByText(f.kit.name)).toBeNull();
});

it("旧草稿和离线任务不能把专属编号写入共享外键，也不能重复关联", () => {
  for (const [kitId,parts,valid] of [[f.kit.id, [], false], ["shared", [f.kit.id], false],
    ["", [f.kit.id], true], ["", ["kit:bad"], false]] as const) {
    const data = {...ADD_ITEM_DEFAULT,name:"测试",kitId,modPartIds:[...parts]};
    expect(addItemFormSchema.safeParse(data).success).toBe(valid);
    expect(unmappedParts({item:{kitId},parts:[...parts]} as Pending)).toBe(!valid);
  }
});
