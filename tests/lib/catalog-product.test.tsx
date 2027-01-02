// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCatalogState } from "@/features/kits/useSiteCatalog";
import { useWatchUpdates } from "@/features/kits/useKitWatch";
import { catalogSuggestions } from "@/features/kits/catalogLooks";
import { Card } from "@/features/kits/KitCard";
import { KitHit } from "@/features/kits/KitHit";

const site = vi.hoisted(() => ({
  readKits:vi.fn(), token:"owner", notify: () => {}, pending: [] as Promise<void>[],
}));
vi.mock("@/lib/api/kits/catalog",()=>({
  createSiteCatalogReader:()=>vi.fn(),
  requestKits: async (query:Record<string,string>)=>{
    const url=new URL("/api/lemo/site-kits?"+new URLSearchParams(query),"https://catalog.invalid");
    const data=await (await fetch(url,{headers:{Authorization:site.token}})).json();
    return {...data,items:data.items.map((row:{id:string})=>({...row,id:"kit:"+row.id}))};
  },
  withSitePhotos:()=>({photos:[]}),
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => site.token || null,
  pb: () => ({baseUrl:"https://catalog.invalid",authStore:{
    get token(){ return site.token; }, onChange(fn:()=>void) { site.notify=fn; return () => {}; },
  }}),
}));
vi.mock("@/lib/api/core/site-routing", () => ({sharedAccount:true}));
vi.mock("@/lib/api/core/site-refresh", () => ({
  watchSite(refresh:(current:()=>boolean)=>Promise<void>) {
    let active = true;
    site.pending.push(refresh(()=>active).catch(()=>{}));
    return () => {active=false;};
  },
}));
vi.mock("@/features/auth/useAuth",()=>({useAuth:()=>({user:{id:"owner"},ready:true})}));
vi.mock("@/components/ui/Toast",()=>({useToast:()=>({show:vi.fn()})}));
vi.mock("@/lib/api/kits/search",()=>({kitsByIds:site.readKits,watchedSiteRows:site.readKits,watchedKits:async()=>[]}));
vi.mock("@/lib/api/kits/releases",()=>({releaseFeed:async()=>[]}));
vi.mock("@/features/kits/KitCovers",()=>({useKitCover:()=>undefined}));

const id = "kit:sitefixture0001";
const kit = {id,name:"本站型号",brand:"甲厂"};
afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  site.token="owner";
  site.pending=[];
  localStorage.removeItem("lemo.watch.v1.user.owner");
});

it("两种展示都用带来源的详情链接，普通目录仍走原页面",()=>{
  render(<><Card kit={kit} owned={true} priority /><KitHit kit={kit} priority />
    <Card kit={{...kit,id:id.slice(4)}} owned={false} priority /></>);
  expect(screen.getAllByRole("link").map(link=>link.getAttribute("href"))).toEqual([
    "/tags?type=kit&value=kit%3Asitefixture0001","/tags?type=kit&value=kit%3Asitefixture0001","/kits/sitefixture0001",
  ]);
});

it("未加载、服务失败、重试后空结果和撤权分别处理，过期回包不能恢复旧资料", async ()=>{
  let finish!: (value:string[])=>void;
  const read = vi.fn<()=>Promise<string[]>>().mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce([])
    .mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  const {result} = renderHook(()=>useCatalogState(read));
  expect(result.current.loading).toBe(true);
  await waitFor(()=>expect(result.current.failed).toBe(true));
  act(()=>result.current.retry());
  await waitFor(()=>expect(result.current.value).toEqual([]));
  expect(result.current.status).toBe("ready");
  act(()=>result.current.retry());
  expect(result.current.value).toBeUndefined();
  act(()=>{ site.token="";site.notify(); });
  await act(async()=>{finish(["过期"]);await Promise.all(site.pending);});
  expect(result.current.status).toBe("unauthorized");
  expect(result.current.value).toBeNull();
});

it("相似推荐两种来源都走本站，受限候选再次验权并保持混排顺序", async ()=>{
  const bare=id.slice(4);
  const get = vi.fn(async(url:string,init:RequestInit)=>{
    expect(url.startsWith("/api/kits/similar?id=")).toBe(true);
    expect(init.headers).toEqual({Authorization:"Bearer owner"});
    const source=decodeURIComponent(url.split("=")[1]);
    return Response.json({id:source,items:source===id?[{id:bare}]:[{id},{id:"sitefixture0002"}]});
  });
  vi.stubGlobal("fetch",get);
  site.readKits.mockResolvedValueOnce([kit]);
  expect((await catalogSuggestions(bare)).items.map(row=>row.id)).toEqual([id,"sitefixture0002"]);
  expect(site.readKits).toHaveBeenCalledWith([id]);
  expect((await catalogSuggestions(id)).items.map(row=>row.id)).toEqual([bare]);
  expect(get).toHaveBeenCalledTimes(2);
});

it("想买清单在共享目录成功而本站查询失败时提供重试，成功后恢复原型号",async()=>{
  localStorage.setItem("lemo.watch.v1.user.owner",JSON.stringify({
    wishes:[{id,name:"本站型号",since:"2026-01-01",remind:true}],read:[],brands:[],
  }));
  site.readKits.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce([kit]);
  const {result} = renderHook(useWatchUpdates);
  await waitFor(()=>expect(result.current.failed).toBe(true));
  expect(result.current.updates.index.has(id)).toBe(false);
  act(()=>result.current.retry());
  await waitFor(()=>expect(result.current.updates.index.get(id)).toEqual(kit));
  expect(result.current.failed).toBe(false);
  expect(result.current.loading).toBe(false);
  expect(site.readKits).toHaveBeenCalledTimes(2);
});
