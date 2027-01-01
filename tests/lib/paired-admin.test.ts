import { beforeEach, expect, it, vi } from "vitest";
import { confirmedBody } from "@/lib/api/core/confirm";
import { pbSide } from "@lemo/api-client/site-routing";

const f = vi.hoisted(()=>({
  site:{token:"site",record:{id:"actor"}}, tools:{token:"tools"}, send:vi.fn(), paired:true,
}));
vi.mock("@/lib/pocketbase",()=>({pb:()=>({authStore:f.site}),toolPb:()=>({authStore:f.tools,send:f.send})}));
vi.mock("@/lib/api/core/site-routing",()=>({get sharedAccount(){return f.paired;}}));
const draft = {password:"合成口令",accountId:"actor",action:"attest",note:"本地复核记录"};
beforeEach(()=>{
  f.site.token="site";f.tools.token="tools";f.paired=true;f.send.mockReset();
});

it("仅原账号端核验密码，不接收履职内容，不向本站转发密码",async()=>{
  f.send.mockResolvedValue({code:"a".repeat(48)});
  const result = await confirmedBody(draft,"attest");
  expect(f.send.mock.calls[0][1].body).toEqual({purpose:"attest",password:draft.password});
  expect(result).toEqual({accountId:"actor",action:"attest",note:draft.note,confirmation:"a".repeat(48)});
  f.paired=false;
  expect(await confirmedBody(draft,"attest")).toBe(draft);
  expect(f.send).toHaveBeenCalledTimes(1);
});
it("重签、错号、旧端不返回短票时中断",async()=>{
  for (const account of [f.site,f.tools]) {
    f.send.mockImplementationOnce(async()=>{account.token+="2";return {code:"a".repeat(48)};});
    await expect(confirmedBody(draft,"attest")).rejects.toThrow();
  }
  f.send.mockResolvedValue({record:{id:"actor"}});
  await expect(confirmedBody(draft,"attest")).rejects.toThrow();
  await expect(confirmedBody({...draft,accountId:"other"},"attest")).rejects.toThrow();
});
it("小乐偏好固定走本站，报价必须明确指定来源",()=>{
  for(const suffix of ["","/pref00000000001"]) expect(pbSide("/api/collections/agent_memories/records"+suffix)).toBe("site");
  for(const path of ["/api/collections/kit_prices/records","/api/lemo/kit-market","/api/lemo/kit-dealers"]) {
    expect(pbSide(path)).toBe("tools");
    expect(pbSide(path,"site",true)).toBe("site");
  }
});
