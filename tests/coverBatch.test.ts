import { expect, it, vi } from "vitest";
import { batchReader, coverSubset } from "../src/lib/coverBatch";
import type { KitPreviews } from "../src/lib/kitPreviews";

const covers: KitPreviews = Object.fromEntries(Array.from({length:5200},(_,i)=>{
  const name="kit"+String(i).padStart(5,"0");
  return [name,{image:name,page:"url",site:"source",identity:{name,brand:"a",productNo:"1"},gallery:["more"],info:{scale:"1/12"}}];
}));

it("五千款中只随列表传首批，保留身份校验，不泄露其余图库",()=>{
  const rows=coverSubset(covers,Object.keys(covers).slice(0,30));
  expect(Object.keys(rows)).toHaveLength(30);
  expect(rows.kit00000.identity).toEqual(covers.kit00000.identity);
  expect(rows.kit00000.gallery).toBeUndefined();
  expect(rows.kit00000.info).toBeUndefined();
  expect(rows.kit00030).toBeUndefined();
  expect(Object.keys(coverSubset(covers,["toString","__proto__"]))).toEqual([]);
});

it("分页和筛选请求去重并分批，失败后可以重试",async()=>{
  const read=vi.fn(async(ids:string[])=>coverSubset(covers,ids));
  const load=batchReader(read);
  const ids=Object.keys(covers).slice(100,161);
  const result=await Promise.all([...ids,ids[0]].map(load));
  expect(read.mock.calls.map(([batch])=>batch.length)).toEqual([30,30,1]);
  expect(result.map(r=>r?.image)).toEqual([...ids,ids[0]]);
  read.mockRejectedValueOnce(Error("offline"));
  expect(await load(ids[0])).toBeUndefined();
  expect((await load(ids[0]))?.image).toBe(ids[0]);
});

it("按实际排序预取，卡片复用在途和短期结果，过期重新读取", async () => {
  const read = vi.fn(async (ids: string[]) => coverSubset(covers, ids));
  const load = batchReader(read, 30_000);
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  try {
    const ids = ["kit05001", "kit00003", "missing"];
    await Promise.all([...ids, ...ids].map(load));
    expect(read).toHaveBeenCalledWith(ids);
    expect((await load(ids[0]))?.image).toBe(ids[0]);
    expect(await load("missing")).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
    now.mockReturnValue(31001);
    await load(ids[0]);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
  }
});
