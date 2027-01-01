// @vitest-environment happy-dom
import {act,cleanup,render,renderHook,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {useKitVersions} from "@/features/kits/useKitVersions";
import Community,{KitPostList} from "@/features/kits/KitCommunity";

const api = vi.hoisted(()=>({
  token:"owner",change:()=>{},catalog:vi.fn(),pool:vi.fn(),batch:vi.fn(),search:vi.fn(),posts:vi.fn(),parts:vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing",()=>({sharedAccount:true,toolsOnly:false}));
vi.mock("@/lib/pocketbase",()=>({
  sessionUserId:()=>api.token || null,
  pb:()=>({authStore:{onChange(fn:()=>void){api.change=fn;return ()=>{};}}}),
}));
vi.mock("@/lib/api/core/site-refresh",()=>({
  watchSite(refresh:(current:()=>boolean)=>Promise<void>){
    let active=true;
    void refresh(()=>active).catch(()=>{});
    return ()=>{active=false;};
  },
}));
vi.mock("@/lib/api/cabinet/modTags",()=>({createSiteCatalogReader:()=>api.catalog}));
vi.mock("@/lib/api/kits/search",()=>({combinedCandidates:api.pool,kitsByIds:api.batch,searchKits:api.search,KIT_PAGE_SIZE:30}));
vi.mock("@/features/modparts/ModPartCard",()=>({modPartCover:vi.fn()}));
vi.mock("@/features/kitTags/KitTags",()=>({default:()=><span>玩家标签</span>}));
vi.mock("@/lib/api/modparts/catalog",()=>({listModPartsPage:api.parts}));
vi.mock("@/lib/api/posts/queries",()=>({kitPosts:api.posts}));

const common={id:"sitefixture0001",name:"共享型号",machineCode:"M-01"};
const local={...common,id:"kit:"+common.id,name:"授权型号"};
const accessory={id:"kit:sitefixture0002",name:"配套改件"};
const links=[local,accessory];

beforeEach(()=>{
  api.token="owner";
  api.catalog.mockResolvedValue([local,accessory]);
  api.pool.mockResolvedValue({facets:[local,common]});
  api.batch.mockResolvedValue([common]);
  api.search.mockResolvedValue({items:[common]});
});
afterEach(()=>{cleanup();vi.resetAllMocks();});

it("双向混排同号不同来源的版本，配套款保留，公开详情批次不带机体编号",async()=>{
  const {result,rerender}=renderHook((kit:typeof local)=>useKitVersions(kit,links),{initialProps:local});
  await waitFor(()=>expect(result.current.variants).toEqual([common]));
  expect(result.current.others).toEqual([accessory]);
  expect(api.pool).toHaveBeenCalledWith(expect.objectContaining({machineCode:"M-01"}),[local,accessory]);
  expect(api.batch).toHaveBeenCalledWith([common.id],{titles:"page"});
  rerender(common);
  await waitFor(()=>expect(result.current.variants).toEqual([local]));
  expect(api.search).not.toHaveBeenCalled();
  expect(api.batch).toHaveBeenCalledTimes(1);
  act(()=>{api.token="";api.change();});
  await waitFor(()=>expect(api.search).toHaveBeenCalledTimes(1));
  expect(result.current.variants).toEqual([]);
  expect(result.current.others).toEqual([]);
});

it("换号后忽略旧授权回包，目录失败仍显示公开款并允许重试",async()=>{
  let finish!:(rows:typeof local[])=>void;
  api.catalog.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockRejectedValueOnce(Error("denied"));
  const other={...common,id:"sitefixture0003"};
  const {result}=renderHook(()=>useKitVersions(other));
  act(()=>{api.token="new";api.change();});
  await waitFor(()=>expect(result.current.retry).toBeTypeOf("function"));
  await act(async()=>finish([local]));
  expect(result.current.variants).toEqual([common]);
  act(()=>result.current.retry?.());
  await waitFor(()=>expect(result.current.variants).toEqual([local,common]));
  expect(result.current.retry).toBeUndefined();
});

it("授权源已撤销时不按同号共享款补齐，也不查询机体号",async()=>{
  api.catalog.mockResolvedValueOnce([accessory]);
  const {result}=renderHook(()=>useKitVersions(local,links));
  await act(async()=>{});
  expect(result.current.variants).toEqual([]);
  expect(result.current.others).toEqual([]);
  expect(api.pool).not.toHaveBeenCalled();
  expect(api.batch).not.toHaveBeenCalled();
  expect(api.search).not.toHaveBeenCalled();
});

it("已带标签导航的详情只查当前栏目，保留玩家标签、教程和作品入口",async()=>{
  api.posts.mockResolvedValue({items:[],totalItems:0,totalPages:0});
  const {rerender}=render(<Community kit={local}><span>关联藏品</span></Community>);
  expect(screen.getAllByText("玩家标签")).toHaveLength(1);
  expect(api.posts).not.toHaveBeenCalled();
  expect(api.parts).not.toHaveBeenCalled();
  rerender(<Community kit={local}><KitPostList kit={local} section="制作教程"/></Community>);
  await screen.findByText("暂无教程");
  expect(api.posts).toHaveBeenCalledWith(local.id,true,1,4);
  rerender(<Community kit={local}><KitPostList kit={local} section="玩家作品"/></Community>);
  await screen.findByText("暂无作品");
  expect(api.posts).toHaveBeenCalledWith(local.id,false,1,4);
  expect(api.posts).toHaveBeenCalledTimes(2);
  expect(api.parts).not.toHaveBeenCalled();
});
