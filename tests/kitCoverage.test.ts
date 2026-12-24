import { it, expect } from "vitest";
import { demandCounter } from "../src/lib/kitDemand.server";
import { compatible, identities } from "../scripts/lib/catalog-rules.mjs";
import { DatabaseSync } from "node:sqlite";
import { inspectSeries, coverageIndex, priorityFor } from "../scripts/lib/kit-coverage.mjs";

const item = { k:"a",brand:"万代",productType:"拼装",name:"Bandai RG #40 1/144 RX-78-2 Gundam Ver 2.0 Model Kit",code:"4573102671554",info:{scale:"1/144"} };
const peer = {...item,k:"b",name:"RG 1/144 #40 RX-78-2 Gundam (Ver. 2.0)"};
it("验证相同条码或厂商品番，拒绝错级、错码、单源和错比例",()=>{
  expect(compatible(item,peer)).toBe(true);
  expect(compatible(item,{...peer,name:"MG 1/144 RX-78-2"})).toBe(false);
  expect(compatible(item,{...peer,code:"4573102685377"})).toBe(false);
  expect(compatible(item,{...peer,k:"a"})).toBe(false);
  expect(compatible(item,{...peer,info:{scale:"1/100"}})).toBe(false);
  expect(compatible({...item,code:"",productNo:"2700762"},{...peer,code:"",productNo:"2700762"})).toBe(true);
  expect(identities([{brand:"万代",productNo:"2700762"}]).has({...peer,productNo:"2700762"})).toBe(true);
});
it("一分钟内只记一次，命中即消警，忽略隐私文本，过期回收",()=>{
  const record=demandCounter();
  for(const t of [0,1,60000]) expect(record("RG元祖",true,t)).toBeUndefined();
  const alerts=record("rg元祖",true,120000);
  expect(alerts).toEqual([{term:"RG元祖",hits:3,last:120000}]);
  expect(priorityFor(alerts,120001)({name:"RG 1/144 元祖高达"})).toBe(true);
  expect(priorityFor(alerts,86520000)({name:"RG元祖"})).toBe(false);
  expect(record("RG元祖",false,120001)).toEqual([]);
  for(const t of [0,60000,120000]) expect(record("高达13812345678",true,t)).toBeUndefined();
  expect(record("RG元祖",true,90000000)).toBeUndefined();
});
it("官方品番、条码、说明书及独立外文名可以认领，普通版不吞限定版",()=>{
  const known=coverageIndex([{...item,productNo:"2700762",manualUrl:"https://manual.bandai-hobby.net/menus/detail/1585",jan:item.code,englishName:"RG GUNDAM Ver.2.0"}]);
  for(const r of [{productNo:"2700762"},{jan:item.code},{sourceUrl:"https://manual.bandai-hobby.net/menus/detail/1585"},{englishName:"ＲＧ GUNDAM Ver.2.0"}]) expect(known(r)).toBe(true);
  expect(known({englishName:"RG GUNDAM Ver.2.0 Clear"})).toBe(false);
});

it("单页栏目核验品番，限流时保留快照并暂停请求",async()=>{
  const db=new DatabaseSync(":memory:");
  const html='<title>バンダイプラモデルWEB取説</title><div class="bl_result_item"><a href="/menus/detail/1585"><img src="x"><div class="bl_result_name">RG 1/144 RX-78-2</div></a></div>';
  const get=async (url:string)=> url.includes("detail") ?
    '品番<span class="bl_detail_box_title_en">No.</span></dt><dd class="bl_detail_box_txt">2700762</dd>' : html;
  const args={db,get,now:100000000,records:[],alerts:[]};
  try {
    expect((await inspectSeries(args)).gaps[0].productNo).toBe("2700762");
    const blocked={...args,now:args.now+601000,get:async()=>{throw Error("429")}};
    expect((await inspectSeries(blocked)).review).toBe(1);
    expect((await inspectSeries({...blocked,now:blocked.now+3600000})).status).toBe("等待轮询");
  } finally { db.close(); }
});
