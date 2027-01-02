// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import CollectionTagLinks from "@/features/cabinet/CollectionTagLinks";
import { SameKitActions } from "@/features/cabinet/SameKit";

const f = vi.hoisted(()=>({
  links:vi.fn(), paired:true, token:"owner", change:()=>{}, sites:vi.fn(), shared:vi.fn(), toggle:vi.fn(), labels:vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing",async base=>({
  ...await base<typeof import("@/lib/api/core/site-routing")>(),get sharedAccount(){return f.paired;},
}));
vi.mock("@/lib/config",async base=>({...await base<typeof import("@/lib/config")>(),apiConfig:{backend:"pocketbase"}}));
vi.mock("@/features/cabinet/AddItemSheet",()=>({default:()=>null}));
vi.mock("@/features/kits/useKitWatch",()=>({useKitWatch:()=>({watch:{wishes:[]},key:"user",toggle:f.toggle})}));
vi.mock("@/features/auth/useAuth",()=>({useAuth:()=>({user:{id:"me"},ready:true})}));
vi.mock("@/lib/api/cabinet",()=>({listModTagsByLegacy:f.links}));
vi.mock("@/lib/api/modparts",()=>({}));
vi.mock("@/lib/api/kits/search",()=>({kitsByIds:f.shared}));
vi.mock("@/lib/api/cabinet/modTags",()=>({siteKitBatch:f.sites}));
vi.mock("@/features/kitTags/shared",()=>({load:f.labels,label:()=>"外观联验"}));
vi.mock("@/lib/kitTags/model",()=>({usable:()=>true}));
vi.mock("@/lib/pocketbase",()=>({sessionUserId:()=>f.token,pb:()=>({authStore:{
  onChange:(cb:()=>void)=>{f.change=cb;return ()=>{};},
}})}));
vi.mock("@/lib/api/core/site-refresh",()=>({
  watchSite:(load:(current:()=>boolean)=>Promise<void>)=>{
    let active=true;
    void load(()=>active);
    return ()=>{active=false;};
  },
}));
const id = "kit:sitefixture0001";
const model = {id:"box",modelName:"作品",modPartIds:[id]};
afterEach(()=>{cleanup();f.token="owner";f.paired=true;vi.clearAllMocks();});

it("授权规格、外观和同款操作复用当前行，切号和撤权时一并消失",async()=>{
  f.sites.mockResolvedValueOnce([{id,title:"限定款",grade:"HG",scale:"1/144"}]).mockResolvedValue([]);
  f.labels.mockResolvedValue({items:[{kitId:id,tags:[{tagId:"tag"}]}]});
  render(<CollectionTagLinks model={model} renderSameKit={kit=><SameKitActions kit={kit}/>}/>);
  await screen.findByText("#外观联验");
  expect(screen.getByText("#HG")).toBeTruthy();
  expect(screen.getByText("#1/144")).toBeTruthy();
  expect(screen.getByRole("link",{name:/查看模型资料/}).getAttribute("href")).toContain("kit%3Asitefixture0001");
  expect(screen.getByRole("link",{name:"我也有这款"}).getAttribute("href")).toBe("/cabinet?collectKit=kit%3Asitefixture0001");
  fireEvent.click(screen.getByRole("button",{name:"加入本机想买清单"}));
  expect(f.toggle).toHaveBeenCalledWith(expect.objectContaining({id}));
  expect(f.shared).not.toHaveBeenCalled();
  expect(f.sites).toHaveBeenCalledTimes(1);
  await act(async()=>{f.token="other"; f.change();});
  expect(screen.queryByText("#HG")).toBeNull();
  expect(screen.queryByText("#外观联验")).toBeNull();
  expect(screen.queryByRole("link",{name:"我也有这款"})).toBeNull();
  await act(async()=>{f.token=""; f.change();});
  expect(screen.queryByText("#限定款")).toBeNull();
});

it("国内版占位不触发同号型号、标签或同款读取",()=>{
  f.paired=false;
  render(<CollectionTagLinks model={{...model,modPartIds:["hidden-kit:sitefixture0001"]}} renderSameKit={kit=><SameKitActions kit={kit}/>}/>);
  expect(f.shared).not.toHaveBeenCalled();
  expect(f.sites).not.toHaveBeenCalled();
  expect(f.labels).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});

it("独立展品页登录后用当前可见关系替换匿名占位",async()=>{
  f.links.mockResolvedValue([{modPartId:id}]);
  f.sites.mockResolvedValue([{id,title:"可见型号",grade:"HG"}]);
  f.labels.mockResolvedValue({items:[]});
  render(<CollectionTagLinks model={{...model,ownerId:"owner",modPartIds:["hidden-kit:sitefixture0001"]}}/>);
  await screen.findByText("#可见型号");
  expect(f.links).toHaveBeenCalledWith("box",false,"owner");
  expect(await screen.findByRole("link",{name:"我也有这款"})).toBeTruthy();
  await act(async()=>{f.token=""; f.change();});
  expect(screen.queryByText("#可见型号")).toBeNull();
});
