// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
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
  expect(result.current).toContain("授权新增");
  await waitFor(() => expect(read).toHaveBeenCalledWith({keyword:"",brand:"",grade:"",scale:"",trend:false}));
  rerender(false);
  expect(result.current).not.toContain("授权新增");
  expect(result.current.filter(b=>b==="公开新增")).toHaveLength(1);
  unmount();
});
