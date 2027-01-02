import { pbSide } from "@lemo/api-client/site-routing";
import { readSiteSnapshots } from "@/lib/kitTags/catalog";
import { tagPage } from "@/lib/kitTags/page";
import { createSiteCatalogReader } from "@/lib/api/kits/catalog";
import { matchesKit } from "@/lib/kitMatching";
import { beforeEach, expect, it, vi } from "vitest";
import { withoutKit } from "@lemo/cabinet/links";
import { getModPartInstances } from "@/lib/api/cabinet/modTags";
import { siteKitDetail, siteKitBatch } from "@/lib/api/kits/catalog";
import { taggedModels, taggedPosts } from "@/lib/api/tagHub";
import { tagKey } from "@/lib/siteTags";

const f = vi.hoisted(() => ({
  paired:true, owner:"owner", auth:{token:"initial"},
  site:vi.fn(), tools:vi.fn(), send:vi.fn(), index:vi.fn(), page:vi.fn(), kits:vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({
  get sharedAccount() { return f.paired; }, get toolsOnly() { return !f.paired; },
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId:() => f.owner, toolUserId:() => f.owner,
  pb:() => ({ authStore:f.auth, collection:f.site, send:f.send }),
  toolPb:() => ({ collection:f.tools, authStore:f.auth }),
  toolPublic:() => { throw new Error("不可匿名查询本站型号"); },
}));
vi.mock("@/lib/api/core", () => ({ q:JSON.stringify, rk:() => "tag", remoteBoot:async () => true, derivePhotoUrl:() => "" }));
vi.mock("@/lib/api/posts/photos", () => ({ parsePostRows:() => [] }));
vi.mock("@/lib/api/kits/search", () => ({}));
vi.mock("@/lib/api/modparts/catalog", () => ({}));
const id = "abcde1234567890";
const key = "kit:" + id;
const kit = { id, title:"本站型号" };

beforeEach(() => {
  vi.resetAllMocks();
  f.paired = true;
  f.owner = "owner";
  f.auth.token = "initial";
  f.site.mockReturnValue({getFullList:f.index, getList:f.page});
  f.tools.mockReturnValue({getList:f.kits});
  f.page.mockResolvedValue({items:[]});
});

it("本站目录批量读取、详情和推荐保留来源，绝不以同号共享型号补位", async () => {
  f.send.mockResolvedValue({items:[kit], more:false, related:[{...kit,id:"f".repeat(15)}]});
  expect((await siteKitBatch([key]))[0].id).toBe(key);
  const detail = await siteKitDetail(key);
  expect(detail?.kit.id).toBe(key);
  expect(detail?.related[0].id).toBe("kit:" + "f".repeat(15));
  expect(f.send).toHaveBeenLastCalledWith("/api/lemo/site-kits", expect.objectContaining({query:{id,detail:1},cache:"no-store"}));
  f.send.mockResolvedValue({ items:[], more:false });
  expect(await siteKitDetail(key)).toBeNull();
  expect(f.tools).not.toHaveBeenCalled();
});

it("切号、同号重签、错误回执、国内直达和越界编号全部拒绝", async () => {
  f.send.mockImplementationOnce(async () => {
    f.auth.token = "new";
    return {items:[kit]};
  });
  await expect(siteKitDetail(key)).rejects.toThrow();
  f.send.mockResolvedValue({items:[{...kit,id:"f".repeat(15)}]});
  expect(await siteKitDetail(key)).toBeNull();
  await expect(siteKitDetail("part:" + id)).rejects.toThrow();
  f.owner = "";
  await expect(siteKitDetail(key)).rejects.toThrow();
  f.owner = "owner";
  f.paired = false;
  await expect(siteKitDetail(key)).rejects.toThrow();
  expect(await taggedModels({kind:"kit",value:key},1)).toEqual({items:[],total:0});
  expect(f.send).toHaveBeenCalledTimes(2);
  expect(f.tools).not.toHaveBeenCalled();
});

it("按带来源的关系反查已公开、已审核藏品，替换型号保留其余选择", async () => {
  f.kits.mockResolvedValueOnce({items:[{ownedModelId:"item"}],totalItems:1})
    .mockResolvedValueOnce({items:[{id:"item",legacyId:"old",ownerId:"owner",modelName:"展品"}]})
    .mockResolvedValueOnce({items:[{id:"owner",name:"玩家",handle:"user"}]});
  const result = await taggedModels({kind:"kit",value:key},1);
  expect(result.items[0].href).toBe("/u/user/collectibles/old");
  expect(f.tools.mock.calls.map(call => call[0])).toEqual(["owned_model_parts","owned_models","users"]);
  const filter = f.kits.mock.calls[0][2].filter;
  expect(filter).toContain('siteRef="kit:' + id + '"');
  expect(filter).toContain('reviewKey="" && ownedModelId.isPublic=true && ownedModelId.reviewKey=""');
  expect(f.kits.mock.calls[1][2].filter).toContain('isPublic=true && reviewKey=""');
  expect(filter).not.toContain("kitId=");
  expect(withoutKit(["part:"+id,key,"hidden-kit:link","local:"+id])).toEqual(["part:"+id,"local:"+id]);
});

it("改件标签与装机实例都只查授权工具端，切号丢弃旧结果", async () => {
  f.kits.mockResolvedValueOnce({items:[],totalItems:0});
  await taggedModels({kind:"part",value:id},1);
  expect(f.kits.mock.calls[0][2].filter).toContain('siteRef="part:' + id + '"');
  f.kits.mockImplementationOnce(async () => {
    f.auth.token = "new";
    return {items:[{ownedModelId:"item"}],totalItems:1};
  });
  expect(await getModPartInstances(id)).toEqual([]);
  expect(f.kits.mock.calls[1][2].filter).toBe(f.kits.mock.calls[0][2].filter);
  expect(f.kits).toHaveBeenCalledTimes(2);
  expect(f.site).not.toHaveBeenCalled();
});

it.each([{kind:"brand",value:"小T"},{kind:"line",value:"小T · 铁啸"}] as const)(
  "占位型号不带品牌，先按共享目录确认 $kind 再去重分页", async tag => {
    f.index.mockResolvedValue([
      {id:"both",tags:[tagKey(tag)],kitId:id},
      {id:"inferred",kitId:id},
      {id:"different",kitId:"other"},
    ]);
    f.kits.mockResolvedValue({items:[{id,name:"铁啸",brand:"小T"},{id:"other",name:"铁啸",brand:"其他"}]});
    const result = await taggedPosts(tag,1);
    expect(f.index.mock.calls[0][0].filter).not.toContain("kitId.brand");
    expect(f.tools).toHaveBeenCalledWith("kits");
    expect(f.site).toHaveBeenCalledWith("posts");
    expect(result.total).toBe(2);
    expect(f.page.mock.calls[0][2].filter).toContain("inferred");
    expect(f.page.mock.calls[0][2].filter).not.toContain("different");
  });

it.each([{kind:"brand",value:"小T"},{kind:"line",value:"小T · 铁啸"}] as const)(
  "本站关联型号按 $kind 归组，同号共享行不参与，直接标签不重复", async tag => {
    const scoped = tagKey({kind:"kit",value:key});
    f.index.mockResolvedValue([{id:"both",tags:[tagKey(tag),scoped]}, {id:"local",tags:[scoped]}, {id:"shared",kitId:id}]);
    f.kits.mockResolvedValue({items:[{id,name:"同号共享",brand:"其他"}]});
    f.send.mockResolvedValue({items:[{id,title:"铁啸",brand:"小T"}]});
    expect((await taggedPosts(tag,1)).total).toBe(2);
    expect(f.send.mock.calls[0][1].query).toEqual({ids:id});
    expect(f.page.mock.calls[0][2].filter).toContain("local");
    expect(f.page.mock.calls[0][2].filter).not.toContain("shared");
    f.send.mockResolvedValue({items:[]});
    expect((await taggedPosts(tag,1)).total).toBe(1);
  });

it("展品按已审关系补入品牌页，授权查询只认公开展品，先去重再排序分页",async () => {
  const links = vi.fn().mockResolvedValue([
    {ownedModelId:"first",siteRef:key},{ownedModelId:"second",siteRef:key},{ownedModelId:"second",siteRef:key},
  ]);
  f.tools.mockImplementation(name => name === "owned_model_parts" ? {getFullList:links} : {getFullList:f.index,getList:f.kits});
  f.index.mockResolvedValue([{id:"first",brand:"小T",created:"2025"}]);
  f.send.mockResolvedValue({items:[{id,title:"铁啸",brand:"小T"}]});
  f.kits.mockResolvedValueOnce({items:[{id:"second",created:"2026"}]}).mockResolvedValueOnce({items:[]});
  expect((await taggedModels({kind:"brand",value:"小T"},1)).total).toBe(2);
  expect(links.mock.calls[0][0].filter).toContain('reviewKey="" && ownedModelId.isPublic=true');
  expect(f.index.mock.calls[0][0].filter).toBe('legacyId!="" && isPublic=true && reviewKey=""');
  const [extra, final] = f.kits.mock.calls;
  expect(extra[2].filter).toContain('isPublic=true && reviewKey="" && (id="second")');
  expect(final[2].filter).toContain('id="second" || id="first"');
});

it("标签快照、检索和审核按目录路由，复用原筛选和核验结论",async()=>{
  expect(pbSide("/api/lemo/kit-tags","site",true)).toBe("site");
  expect(pbSide("/api/lemo/kit-tags","tools")).toBe("tools");
  const review={edition:"e",head:"h",payload:JSON.stringify([{tagId:"hair.white",scope:"default",polarity:"present"}])};
  f.send.mockResolvedValue({items:[{...kit,review}],more:false});
  const [row]=await readSiteSnapshots(key);
  expect(row.kitId).toBe(key);
  const page=tagPage(new URLSearchParams("tag=hair.white"),[{kit:{id:key,name:row.name}}],new Map([[key,row]]),()=>[]);
  expect(page.verified).toBe(1);
  await expect(readSiteSnapshots(id)).rejects.toThrow();
  expect(f.send).toHaveBeenCalledTimes(1);
  const [model] = await createSiteCatalogReader()();
  expect(matchesKit(model,{keyword:"白发",grade:"",brand:"",scale:""})).toBe(true);
  expect(f.tools).not.toHaveBeenCalled();
});
