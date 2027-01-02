import { expect, it, vi } from "vitest";
import { filteredPage } from "@/lib/api/kits/budget";
import { communityPrefix } from "@/features/kits/communityPrefix";

vi.mock("@/lib/api/kits/search",()=>({KIT_PAGE_SIZE:3}));
vi.mock("@/lib/api/kits/prices",()=>({}));

it("少回详情时补齐首屏，续页从新位置开始且保留不完整提示",async()=>{
  const site = [{id:"kit:local",name:"本站"}];
  const read = async (ids:string[]) => ids.filter(id=>!id.startsWith("gone")).map(id=>({id,name:id}));
  const original = {ids:["gone","a","kit:local","gone2","b","c","gone3","d"],partial:false};
  const first = await filteredPage(original,1,site,read);
  expect(first.items.map(k=>k.id)).toEqual(["a","kit:local","b"]);
  expect(first.snapshot.partial).toBe(true);
  const next = await filteredPage(first.snapshot,2,site,read);
  expect(next.items.map(k=>k.id)).toEqual(["c","d"]);
  expect(next.total).toBe(5);
  expect(original.ids).toHaveLength(8);
  const empty = await filteredPage({ids:["gone"]},1,[],read);
  expect(empty).toMatchObject({items:[],total:0,snapshot:{partial:true}});
});

it("同款单页少回重读，持续不完整时要求重试",async()=>{
  const short = {totalItems:2,totalPages:1,entries:[{href:"a"}]};
  const full = {...short,entries:[{href:"a"},{href:"b"}]};
  const read = vi.fn().mockResolvedValueOnce(short).mockResolvedValueOnce(full).mockResolvedValue(short);
  expect((await communityPrefix(4,read,()=>true))?.entries).toEqual(full.entries);
  await expect(communityPrefix(4,read,()=>true)).rejects.toThrow("重试");
});
