import { vi } from "vitest";
import {expect,it} from "vitest";
import {trial} from "../scripts/lib/pdd-targets.mjs";
import {eligible,flagOutliers} from "../scripts/lib/pdd-match.mjs";
import {pdd} from "../scripts/lib/pdd-prices.mjs";
import {sample} from "../scripts/lib/market-feed.mjs";

const goods = {goods_name:"万代 MG 1/100 自由高达 2.0",goods_sign:"one",min_group_price:20800};
const env = {PDD_CLIENT_ID:"app",PDD_CLIENT_SECRET:"key",PDD_PID:"1_2"};
const target=trial[0];

it("缺少店铺编号可比价，双关键词去重并传递所属搜索编号，发布需显式核实",async()=>{
  const api=pdd(env,async(_url,init)=>{
    const params=init?.body as URLSearchParams;
    if(params.has("keyword")) return Response.json({goods_search_response:{
      search_id:params.get("keyword"),goods_list:[goods]}});
    expect(params.get("search_id")).toBe(target.query);
    return Response.json({goods_detail_response:{goods_details:[goods]}});
  },async()=>{});
  const providers={pinduoduo:{ready:async()=>true,collect:api.collect}};
  const approval={kit:target.kit,platform:"pinduoduo",shop:null,item:"one",title:goods.goods_name,
    floor:18000,singleStock:true,expires:"2099-01-01"};
  const rows=await sample(providers,[target],[approval]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({shop:null,cents:20800,confirmed:false});
  const verified=await sample(providers,[target],[{...approval,verifiedWithoutShop:true}]);
  expect(verified[0].confirmed).toBe(true);
});

it("编号允许单侧缺失和十进制字符串，拒绝冲突或异常值",async()=>{
  async function check(a:unknown,b:unknown){
    const api=pdd(env,async(_url,init)=>Response.json((init?.body as URLSearchParams).has("keyword")
      ? {goods_search_response:{goods_list:[{...goods,mall_id:a}]}}
      : {goods_detail_response:{goods_details:[{...goods,mall_id:b}]}}),async()=>{});
    return api.collect(target);
  }
  for(const [a,b] of [[12,null],[undefined,"12"],["12",12]])expect(await check(a,b)).toMatchObject([{shop:"12"}]);
  expect(await check("12",13)).toMatchObject([{reason:expect.any(String)}]);
  for (const id of ["abc",0,-1,1.2,true])expect(await check(id,null)).toEqual([]);
});

it("核对品牌、品番后缀、版本、混售与超长发货期",()=>{
  const accepts=(index:number,name:string)=>eligible(trial[index],{...goods,goods_name:name});
  expect(accepts(2,"摩动核 哪吒 MNP-XH04天英星")).toBe(true);
  expect(accepts(5,"万代高达 RG36 海牛 Hi-ν 1/144")).toBe(true);
  for(const suffix of ["T","2"," 白起 敖丙"," 威武色"," 彩透","【90天内发货】","单卖","免拼"])
    expect(accepts(2,"摩动核 哪吒 MNP-XH04"+suffix)).toBe(false);
  for(const suffix of [" MGEX"," HG"," 国产"," 1/144"," 散件"," 混售"," 差价"," 盒损"," 灯组"])
    expect(accepts(0,goods.goods_name+suffix)).toBe(false);
  expect(accepts(1,"万代 MG 1/100 强袭自由高达 非MGEX")).toBe(false);
  expect(accepts(8,"万代 HG 1/144 风灵高达 改修型")).toBe(false);
  expect(accepts(7,"万代 RG 1/144 RX-78 元祖 2.0")).toBe(false);
});

it("异常低价只保留待查金额，候选不足三条不推断行情",()=>{
  const list=[100,20100,20200,20200,40000].map(cents=>({cents,title:"同款"}));
  expect(flagOutliers(list)[0]).toEqual({referenceCents:100,title:"同款",reason:expect.any(String)});
  expect(flagOutliers(list)[1]).toEqual(list[1]);
  expect(flagOutliers(list.slice(0,2))).toEqual(list.slice(0,2));
  const even = [14000,17000,24000,25000].map(cents=>({cents}));
  expect(flagOutliers(even)).toEqual(even);
});
it("等级按词界识别，不从机体编号或相邻英文单词中截取",()=>{
  const kit={query:"万代 HG 1/144 寒地型吉姆",omit:[]};
  const ok=(s:string)=>eligible(kit,{...goods,goods_name:"万代 1:144 寒地型吉姆 "+s});
  expect(ok("HGUC 038 RGM-79D")).toBe(true);
  expect(ok("HG GUNDAM GP03")).toBe(true);
  expect(ok("HGUC 038 RG 另选")).toBe(false);
  expect(ok("RGM-79D")).toBe(false);
  expect(ok("MG 1/100")).toBe(false);
});

it("机体别名仅适用于对应系列，编号或机型冲突时拒绝",()=>{
  const ok=(model:string,offer:string)=>eligible({query:"万代 HG 1/144 "+model,omit:[]},
    {...goods,goods_name:"万代 HG 1/144 "+offer});
  expect(ok("座天使 二型","Throne Zwei 座天使高达2号机")).toBe(true);
  expect(ok("座天使 二型","座天使 GNW-002")).toBe(true);
  for (const bad of ["座天使3号机","座天使12号机","GNW-001 座天使二型","座天使一型 二型"])
    expect(ok("座天使 二型",bad)).toBe(false);
  expect(ok("梅萨 F1","梅萨 F01型")).toBe(true);
  for (const bad of ["梅萨 F02","梅萨 F10","梅萨 F01型 F02型","梅萨拉 F01"])
    expect(ok("梅萨 F1",bad)).toBe(false);
  expect(ok("GP03S","HGUC 025 GP03 Gundam GP03")).toBe(true);
  expect(ok("GP03S","GP03S 雄蕊")).toBe(true);
  for (const bad of ["GP03","HGUC 025 GP03D","HGUC 0250 GP03","HGUC 025 GP03 石斛兰"])
    expect(ok("GP03S",bad)).toBe(false);
});

it.each(["member.authority.query","goods.search","goods.detail"])("40009 在 %s 触发时停止后续请求并保留其他渠道",async stage=>{
  const api=vi.fn(async(_url:unknown,init?:RequestInit)=>{
    const method=(init?.body as URLSearchParams).get("type")?.slice(8);
    if(method===stage)return Response.json({error_response:{error_code:50001,sub_code:40009}});
    if(method==="member.authority.query")return Response.json({authority_query_response:{bind:1}});
    return Response.json({goods_search_response:{goods_list:[goods,{...goods,goods_sign:"two"}]}});
  });
  const client=pdd(env,api,async()=>{});
  const rows=await sample({pinduoduo:client,jd:{ready:async()=>true,collect:async()=>[goods]}},[trial[0],trial[1]],[]);
  expect(rows[0]).toMatchObject({platform:"pinduoduo",restricted:true});
  expect(rows[1].platform).toBe("jd");
  await expect(client.ready()).rejects.toMatchObject({code:"40009"});
  expect(api).toHaveBeenCalledTimes(stage==="goods.detail"?4:stage==="goods.search"?2:1);
});
