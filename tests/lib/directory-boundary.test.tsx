// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LibraryOperations } from "@/features/kits/KitAdmin";

const api = vi.hoisted(()=>({paired:true, list:vi.fn(), review:vi.fn(), save:vi.fn()}));
vi.mock("@/lib/api/core/site-routing",async original=>({
  ...await original<typeof import("@/lib/api/core/site-routing")>(),
  get sharedAccount(){return api.paired;},
}));
vi.mock("@/lib/api/admin/content",()=>({saveKit:api.save}));
vi.mock("@/lib/api/kits/requests",()=>({listKitRequests:api.list,reviewKitRequest:api.review}));
afterEach(()=>{cleanup();vi.clearAllMocks();});

it.each([true,false])("仅当前目录在架型号能核对收录申请，导入保留当前目录（配对 %s）",async paired=>{
  api.paired=paired;
  api.list.mockResolvedValue({items:[{id:"request",title:"本站测试款"}]});
  const kit = {id:"test",name:"本站测试款"};
  const refresh = vi.fn();
  const panel = (retired:boolean)=><LibraryOperations site={paired}
    list={[{...kit,siteRetired:retired}]} refresh={refresh} />;
  const {rerender}=render(panel(true));
  fireEvent.click(screen.getByText("查看待处理申请"));
  const accept = await screen.findByText("已收录");
  expect(accept.hasAttribute("disabled")).toBe(true);
  rerender(panel(false));
  fireEvent.click(screen.getByText("已收录"));
  await waitFor(()=>expect(api.review).toHaveBeenCalledWith("request","accepted",kit));
  fireEvent.change(screen.getByLabelText("商品资料 JSON"),{target:{value:JSON.stringify([{name:"新增款"}])}});
  fireEvent.click(screen.getByText("校验并导入"));
  await waitFor(()=>expect(api.save).toHaveBeenCalledWith(null,{name:"新增款"},paired));
});

it("完整站切至共享目录不显示本站申请",()=>{
  api.paired=true;
  render(<LibraryOperations list={[]} site={false} refresh={vi.fn()} />);
  expect(screen.queryByText("查看待处理申请")).toBeNull();
  expect(screen.getByText(/国内版也可见/)).toBeTruthy();
  expect(api.list).not.toHaveBeenCalled();
});
