// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useBrandOptions } from "@/features/kits/useBrandOptions";
const read = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/kits/search", () => ({libraryCandidates:read}));

it("公开新厂商和授权厂商共用选项，撤权后仅移除授权项", async () => {
  read.mockResolvedValue({facets:[{brand:"公开新增"}]});
  const {result,rerender,unmount} = renderHook((enabled:boolean) =>
    useBrandOptions(enabled, enabled ? [{id:"1",name:"a",brand:"授权新增"},{id:"2",name:"b",brand:"公开新增"}] : []),
    {initialProps:false});
  expect(read).not.toHaveBeenCalled();
  rerender(true);
  expect(result.current.options).toContain("授权新增");
  await waitFor(() => expect(read).toHaveBeenCalledWith({keyword:"",brand:"",grade:"",scale:"",trend:false}));
  rerender(false);
  expect(result.current.options).not.toContain("授权新增");
  expect(result.current.options.filter(b=>b==="公开新增")).toHaveLength(1);
  unmount();
});

it("刷新失败保留上次公开厂商，授权厂商立即移除，重试补齐新结果", async () => {
  read.mockResolvedValueOnce({facets:[{brand:"公开甲"}]}).mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({facets:[{brand:"公开乙"}]});
  const {result,rerender,unmount} = renderHook((signed:boolean)=>useBrandOptions(true,signed?[{id:"A",name:"A",brand:"授权甲"}]:[]), {initialProps:true});
  await waitFor(()=>expect(result.current.options).toContain("公开甲"));
  rerender(false);
  act(()=>result.current.retry());
  await waitFor(()=>expect(result.current.failed).toBe(true));
  expect(result.current.options).toContain("公开甲");
  expect(result.current.options).not.toContain("授权甲");
  act(()=>result.current.retry());
  await waitFor(()=>expect(result.current.options).toContain("公开乙"));
  expect(result.current.options).not.toContain("公开甲");
  expect(result.current.failed).toBe(false);
  unmount();
});
