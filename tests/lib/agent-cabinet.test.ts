import { expect, it, vi } from "vitest";
import PocketBase from "pocketbase";
import { readCabinet } from "@/lib/agent/cabinet";

it("跨页筛选展柜，不发送关键词，只将限量后的本人资料交给小乐", async () => {
  const client = new PocketBase("https://example.invalid");
  const sent = vi.spyOn(client,"send").mockImplementation(async (path,options) => {
    const physical = path.includes("/owned_models/");
    const match = options?.query?.page === 2;
    const row = {ownerId:"me",modelName:match && !physical ? "仅本站" : "展示款",
      brand:match ? "仅本站" : "",note:"私密",id:"hidden"};
    return {items:Array(match ? 42 : 200).fill(row),totalPages:2,totalItems:242};
  });
  const {physical,virtual} = await readCabinet(client,"me","仅本站");
  expect(sent).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(sent.mock.calls)).not.toContain("仅本站");
  expect(physical.total).toBe(42);
  expect(physical.items).toHaveLength(40);
  expect(virtual.items).toHaveLength(20);
  expect(physical.truncated && virtual.truncated).toBe(true);
  expect(JSON.stringify([physical,virtual])).not.toMatch(/私密|hidden/);
});

it("不匹配的记录也先核实归属，读到其他人的行时停止", async()=>{
  const client = new PocketBase("https://example.invalid");
  vi.spyOn(client,"send").mockResolvedValue({totalPages:1,items:[{ownerId:"other"}]});
  await expect(readCabinet(client,"me","仅本站")).rejects.toThrow("归属");
});
