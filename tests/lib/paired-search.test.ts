// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { brandCatalog, combinedCandidates, searchKits, watchedKits } from "@/lib/api/kits/search";
import { kitLines } from "@/lib/kitLines";

const f = vi.hoisted(() => ({ list: vi.fn(), tools: vi.fn(), token:"owner" }));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), apiConfig:{backend:"pocketbase"},
}));
vi.mock("@/lib/api/core/site-routing", async original => ({
  ...await original<typeof import("@/lib/api/core/site-routing")>(), sharedAccount:true,
  configuredRoutes: () => ({web:{tools:"https://tools.example"}}),
}));
vi.mock("@/lib/pocketbase", () => ({
  pb:() => ({authStore:{token:f.token}}), toolPb:f.tools,
  toolPublic:() => ({collection:() => ({getFullList:f.list})}),
}));
vi.mock("@/lib/api/core", () => ({q:JSON.stringify,rk:() => null,remoteBoot:async () => true}));

const shared = {id:"abcde1234567890",name:"铁啸",brand:"小T",jan:"4901234567890"};
const site = {...shared,id:"kit:"+shared.id,name:"铁啸 特装",extraBarcodes:"4901234567883"};
const base = {keyword:"",grade:"",brand:"",scale:"",catalog:true};
afterEach(() => { vi.unstubAllGlobals(); f.token = "owner"; });

it("普通搜索、条码和筛选只 POST 本站，禁止跨站重定向",async () => {
  const fetch = vi.fn(async () => Response.json({items:[],total:0}));
  vi.stubGlobal("fetch",fetch);
  for (const keyword of ["铁啸 特装",shared.jan,""]) {
    await searchKits({...base,keyword,brand:"小T"},1);
    expect(fetch).toHaveBeenLastCalledWith("/api/search/kits",expect.objectContaining({
      method:"POST",redirect:"error",mode:"same-origin",body:expect.stringContaining("小T"),
    }));
  }
  expect(f.tools).not.toHaveBeenCalled();
  expect(f.list).not.toHaveBeenCalled();
});

it("索引故障只匿名读取固定公共字段，条码、组合词、产品线和订阅在本地匹配",async () => {
  const fetch = vi.fn(async () => new Response(null,{status:503}));
  vi.stubGlobal("fetch",fetch);
  f.list.mockResolvedValue([shared]);
  expect((await searchKits({...base,keyword:shared.jan},1)).items[0].id).toBe(shared.id);
  expect((await brandCatalog(shared.brand)).kits).toHaveLength(1);
  expect(await watchedKits(["本站机密"],[site.id])).toHaveLength(0);
  const query = {...base,trend:false,brand:"小T",line:kitLines(site)[0]};
  for (const keyword of [site.extraBarcodes,"铁啸 特装"]) {
    const rows = await combinedCandidates({...query,keyword},[site]);
    expect(rows.facets.map(k=>k.id)).toEqual([site.id]);
  }
  f.token="";
  expect((await combinedCandidates({...query,keyword:site.extraBarcodes},[site])).facets).toEqual([]);
  expect(f.list).toHaveBeenCalledTimes(1);
  expect(f.list.mock.calls[0][0]).not.toHaveProperty("filter");
  expect(f.tools).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledWith("https://tools.example/api/kit-titles",expect.not.objectContaining({body:expect.anything()}));
});

it("完整检索只向本站提交授权，沿用统一顺序，换票拒收在途结果", async()=>{
  const facets = [site,shared];
  const fetch = vi.fn(async()=>Response.json({scoped:true,facets,lines:[],kind:"exact"}));
  vi.stubGlobal("fetch",fetch);
  const query = {...base,keyword:"铁啸",trend:false};
  expect((await combinedCandidates(query,[site])).facets).toEqual(facets);
  expect(fetch).toHaveBeenCalledWith("/api/search/kits",expect.objectContaining({
    mode:"same-origin",redirect:"error",headers:expect.objectContaining({Authorization:"Bearer owner"}),
  }));
  const pending = combinedCandidates(query,[site]);
  f.token="new";
  await expect(pending).rejects.toThrow("账号已变化");
});

it("匿名首页预载复用后不混入私有型号，热门缺源时只返回已知结果",async()=>{
  const page = {facets:[shared],kind:"exact" as const,lines:[]};
  const blank = {keyword:"",grade:"",brand:"",scale:"",trend:false};
  const result = await combinedCandidates(blank,[site],undefined,Promise.resolve(page));
  expect(result.facets).toEqual([shared,site]);
  expect(page.facets).toEqual([shared]);
  const trends = await combinedCandidates({...blank,trend:true},[site],[site.id],null);
  expect(trends.partial).toBe(true);
  expect(trends.facets).toEqual([site]);
  await expect(combinedCandidates({...blank,trend:true},[],[],null)).rejects.toThrow();
});
