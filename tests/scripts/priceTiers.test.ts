import { expect,it } from "vitest";
import { dayOf,due,rank,quote,sameTitle } from "../../scripts/lib/price-tiers.mjs";

it("按北京时间跨日、七日和自然月末排队",()=>{
  expect(dayOf(Date.parse("2026-12-22T16:00:00Z"))).toBe("2026-12-23");
  expect(due("2026-12-22","日","2026-12-22")).toBe(false);
  expect(due("2026-12-22","周","2026-12-28")).toBe(false);
  expect(due("2026-12-22","周","2026-12-29")).toBe(true);
  expect(due("2028-01-31","月","2028-02-28")).toBe(false);
  expect(due("2028-01-31","月","2028-02-29")).toBe(true);
});

it("公开信号优先，日周月分组互斥且完整",()=>{
  const kits=Array.from({length:1200},(_,id)=>({id:String(id),brand:"测试",name:"样品"}));
  const result=rank(kits,new Map([["999",{cabinets:2}]]),"2026-12-22");
  expect(result[0].kit.id).toBe("999");
  expect(result[99].tier).toBe("日");
  expect(result[100].tier).toBe("周");
  expect(result[1099].tier).toBe("周");
  expect(result[1100].tier).toBe("月");
});

it("目录原币隔离定金、零价、混售与不可售",()=>{
  const v={id:1,title:"全額",available:true,price:"5900"};
  const get=(variants:typeof v[])=>quote({title:"模型",variants},"JPY");
  expect(get([v,{...v,title:"予約金"}])).toMatchObject({amount:"5900",currency:"JPY"});
  expect(get([{...v,title:"残金"}])).toBeUndefined();
  expect(get([{...v,price:"0"}])).toBeUndefined();
  expect(get([{...v,title:"A"},{...v,title:"B"}])).toBeUndefined();
  expect(get([{...v,available:false}])?.state).toBe("不可售标价");
});

it("排除标题中作为否定和对比的拼装等级",()=>{
  const kit={name:"RG 1/144 剑装脉冲高达",brand:"万代",grade:"RG"};
  expect(sameTitle(kit,"万代 剑装 脉冲高达 非RG")).toBe(false);
  expect(sameTitle(kit,"万代 RG 剑装 脉冲高达")).toBe(true);
});

it("拒绝同一标题的两款机娘和异版",()=>{
  const kit={name:"解限机 UBP-A04S 黑豹",brand:"将魂姬",grade:"other"};
  const title="将魂姬 解限机 UBP-A04S黑豹";
  expect(sameTitle(kit,title)).toBe(true);
  expect(sameTitle(kit,title+" 矛隼")).toBe(false);
  expect(sameTitle(kit,title+" 限定")).toBe(false);
});
