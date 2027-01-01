// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { communityPrefix } from "@/features/kits/communityPrefix";
import { useLatestPrices } from "@/features/kits/KitPrices";
import { useSiteLibrary } from "@/features/kits/useSiteLibrary";
import { currentHour } from "@/lib/kitPrices";

const data = vi.hoisted(() => ({
  local:vi.fn(), shared:vi.fn(), id:"sitefixture0001",
}));
vi.mock("@/lib/api/core/site-routing", () => ({sharedAccount:true}));
vi.mock("@/lib/api/core/site-refresh", () => ({
  watchSite(refresh:(current:()=>boolean)=>Promise<void>) {
    let active = true;
    void refresh(()=>active).catch(()=>{});
    return () => {active=false;};
  },
}));
vi.mock("@/lib/api/cabinet/modTags",()=>({
  createSiteCatalogReader:()=>async()=>[{id:"kit:"+data.id,name:"测试机体"}],
}));
vi.mock("@/lib/pocketbase", () => {
  const db = (getFullList:typeof data.local) => ({
    authStore:{token:"owner",onChange:()=>()=>{}},
    filter: (_:string, {id}:{id:string}) => id,
    collection:()=>({getFullList}),
  });
  return {sessionUserId:()=>"owner",pb:()=>db(data.local),toolPb:()=>db(data.shared)};
});
afterEach(()=>{cleanup();vi.resetAllMocks();vi.unstubAllGlobals();});

it.each([true,false])("一侧报价失败仍保留另一侧同号型号的报价，重试可恢复 %s", async local => {
  const report = vi.fn();
  const kits = [data.id,"kit:"+data.id].map(id=>({id,name:id}));
  const row = {kit:data.id,hour:currentHour(),jd:1000};
  data.local.mockResolvedValue([row]);
  data.shared.mockResolvedValue([row]);
  (local ? data.local : data.shared).mockRejectedValueOnce(Error("不可用"));
  const hook = renderHook((n:number)=>useLatestPrices(kits,report,n),{initialProps:0});
  await waitFor(()=>expect(report).toHaveBeenLastCalledWith(true));
  expect(Object.keys(hook.result.current)).toEqual([kits[local ? 0 : 1].id]);
  hook.rerender(1);
  await waitFor(()=>expect(Object.keys(hook.result.current)).toHaveLength(2));
  expect(report).toHaveBeenLastCalledWith(false);
  expect(data.shared.mock.calls[0][0].filter).not.toContain("kit:");
});

it("今日报价失败不撤下授权目录，成功的空报价与失败可区分", async () => {
  vi.stubGlobal("fetch",async()=>Response.json([]));
  data.local.mockRejectedValueOnce(Error("不可用")).mockResolvedValue([]);
  const hook = renderHook((n:number)=>useSiteLibrary(true,1,n),{initialProps:0});
  await waitFor(()=>expect(hook.result.current.value?.prices).toBeNull());
  expect(hook.result.current.value?.rows[0].id).toBe("kit:"+data.id);
  hook.rerender(1);
  await waitFor(()=>expect(hook.result.current.value?.prices?.labels).toEqual({}));
});

it("跨百条分批期间撤下与插入同样数量的内容，丢弃漂移前缀", async()=>{
  const rows = Array.from({length:110},(_,i)=>({href:String(i)}));
  const read = vi.fn(async(page:number,size:number)=>{
    const entries = rows.slice((page-1)*size,page*size);
    if (read.mock.calls.length===1) rows.splice(0,1,{href:"最新"});
    return {entries,totalItems:110,totalPages:2};
  });
  const result = await communityPrefix(104,read,()=>true);
  expect(result?.entries).toEqual(rows.slice(0,104));
  expect(read).toHaveBeenCalledTimes(6);
});

it("连续偏移时有限重试，过期请求不再翻页",async()=>{
  const read = vi.fn(async()=>({entries:Array.from({length:100},(_,i)=>({href:String(i)})),totalItems:120,totalPages:2}));
  await expect(communityPrefix(104,read,()=>true)).rejects.toThrow("重试");
  expect(read).toHaveBeenCalledTimes(6);
  expect(await communityPrefix(104,read,()=>false)).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(6);
});
