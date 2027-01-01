// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SimilarKits, useSimilarKits } from "@/features/kits/SimilarKits";

const auth = vi.hoisted(()=>({token:"lweb_test",change:()=>{}}));
vi.mock("@/lib/api/core/site-routing",()=>({sharedAccount:true}));
vi.mock("@/lib/kitTags/catalog",()=>({readSiteSnapshots:async()=>[{images:["仅当前账号可用"]}]}));
vi.mock("@/lib/pocketbase",()=>({
  sessionUserId:()=>auth.token || null,
  pb:()=>({authStore:{token:auth.token,onChange(fn:()=>void){auth.change=fn;return ()=>{};}}}),
}));
vi.mock("@/lib/api/core/site-refresh",()=>({
  watchSite(refresh:(current:()=>boolean)=>Promise<void>) {
    let active=true;
    void refresh(()=>active).catch(()=>{});
    return ()=>{active=false;};
  },
}));
vi.mock("@/lib/api/kits/search",()=>({kitsByIds:async()=>[{id:"kit:sitefixture0002",name:"已核验型号"}]}));
const id="kit:sitefixture0001";
function Probe() {
  const advice=useSimilarKits(id);
  return <SimilarKits items={advice?.items} retry={advice?.retry}/>;
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("推荐失败可重试，部分成功仍有提示，撤权后清除名称",async()=>{
  const request=vi.fn().mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({id,partial:true,items:[{id:"kit:sitefixture0002",verified:[]}]}));
  vi.stubGlobal("fetch",request);
  render(<Probe/>);
  fireEvent.click(await screen.findByRole("button",{name:"重试"}));
  expect(await screen.findByText("已核验型号")).toBeTruthy();
  expect(screen.getByText(/部分相似款暂时无法匹配/)).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
  act(()=>{auth.token="";auth.change();});
  await waitFor(()=>expect(screen.queryByText("已核验型号")).toBeNull());
});
