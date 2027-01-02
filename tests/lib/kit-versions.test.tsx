// @vitest-environment happy-dom
import {act,cleanup,fireEvent,render,renderHook,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {useKitVersions} from "@/features/kits/useKitVersions";
import Community,{KitSectionList} from "@/features/kits/KitCommunity";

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
  await waitFor(()=>expect(api.pool).toHaveBeenLastCalledWith(expect.objectContaining({machineCode:common.machineCode}),[]));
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
  rerender(<Community kit={local}><KitSectionList kit={local} section="制作教程"/></Community>);
  await screen.findByText("暂无教程");
  expect(api.posts).toHaveBeenCalledWith(local.id,true,1,4);
  rerender(<Community kit={local}><KitSectionList kit={local} section="玩家作品"/></Community>);
  await screen.findByText("暂无作品");
  expect(api.posts).toHaveBeenCalledWith(local.id,false,1,4);
  expect(api.posts).toHaveBeenCalledTimes(2);
  expect(api.parts).not.toHaveBeenCalled();
});

it.each([true,false])("同机体版本一次按完整顺序查询 35 个共享编号，不截断或误传授权编号（登录 %s）",async signed=>{
  if (!signed) api.token="";
  const versions = Array.from({length:35},(_,i)=>({...common,id:"version"+i}));
  const source = signed ? local : common;
  api.pool.mockResolvedValue({facets:[source,...versions,versions[0]]});
  api.batch.mockResolvedValue([...versions].reverse());
  const {result}=renderHook(()=>useKitVersions(source));
  await waitFor(()=>expect(result.current.variants).toEqual(versions));
  expect(api.batch).toHaveBeenCalledWith(versions.map(k=>k.id),{titles:"page"});
  expect(result.current.retry).toBeUndefined();
});

it("同机体详情少回记录时保留有效版本，重试可恢复",async()=>{
  const other={...common,id:"extra"};
  api.pool.mockResolvedValue({facets:[common,other,local]});
  api.batch.mockResolvedValueOnce([common]).mockResolvedValueOnce([common,other]);
  const {result}=renderHook(()=>useKitVersions(local));
  await waitFor(()=>expect(result.current.retry).toBeTypeOf("function"));
  expect(result.current.variants).toEqual([common]);
  act(()=>result.current.retry?.());
  await waitFor(()=>expect(result.current.variants).toEqual([common,other]));
  expect(result.current.retry).toBeUndefined();
});

it("改件标签使用同款档案的适配规则，保留原页码，不查询其他栏目",async()=>{
  api.parts.mockResolvedValue({parts:[],totalItems:18,totalPages:1});
  render(<KitSectionList kit={local} section="适配改件" pager={{index:2,size:18,render:n=><span>总数 {n}</span>}}/>);
  await screen.findByText("总数 18");
  expect(api.parts).toHaveBeenCalledWith({kitId:local.id,currentKit:local,page:2,perPage:18,strict:true});
  expect(api.posts).not.toHaveBeenCalled();
});

it("普通详情按需读取同款栏目，往返保留已加载列表",async()=>{
  api.posts.mockResolvedValue({items:[{id:"A",title:"作品甲",authorName:"甲"}],totalItems:1,totalPages:1});
  api.parts.mockResolvedValue({parts:[],totalItems:0,totalPages:0});
  render(<Community kit={common} />);
  await screen.findByText("作品甲");
  expect(api.parts).not.toHaveBeenCalled();
  expect(api.posts).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:"适配改件"}));
  await screen.findByText("暂无适配改件");
  fireEvent.click(screen.getByRole("button",{name:/玩家作品/}));
  expect(screen.getByText("作品甲")).toBeTruthy();
  expect(api.posts).toHaveBeenCalledTimes(1);
});

it("带页码的同款改件少回记录时保留重试入口",async()=>{
  api.parts.mockResolvedValue({parts:[],totalItems:19,totalPages:2});
  render(<KitSectionList kit={local} section="适配改件" pager={{index:2,size:18,render:()=>null}}/>);
  await screen.findByText("适配改件暂时无法加载");
  expect(screen.queryByText("暂无适配改件")).toBeNull();
  api.parts.mockResolvedValue({parts:[],totalItems:18,totalPages:1});
  fireEvent.click(screen.getByRole("button",{name:"重试"}));
  await screen.findByText("暂无适配改件");
});
