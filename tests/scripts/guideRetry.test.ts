import {expect,it} from "vitest";
import {catalogCny,retryMatch,retryMissing,retryPlan,searchCards,skuMap} from "../../scripts/lib/guide-retry.mjs";
import {dayOf,sameTitle} from "../../scripts/lib/price-tiers.mjs";

const kit={id:"x",brand:"Good Smile Company",name:"黏土人 2814 胜利女神 妮姬 神罚"};
const title="现货 GSC 粘土人2814 神罚";
it("粘黏同义，编号必须完整且不能混售",()=>{
  const plan=retryPlan(kit);
  expect(plan?.query).toBe("粘土人 2814");
  expect(retryMatch(kit,plan,title)).toBe(true);
  for(const t of ["粘土人2814",title+" 2815",title+" 展示盒",title+" 定金","GSC 粘土人2814A 神罚"])
    expect(retryMatch(kit,plan,t)).toBe(false);
});
it("混售飞机不能给两个不同型号记同一金额",()=>{
  for(const name of ["CFA-44","ADF-01"])
    expect(sameTitle({name,brand:"寿屋"},"寿屋 CFA-44红色 ADF-01橙色")).toBe(false);
  const model={brand:"摩动核",name:"MNP-XH06 威远式"};
  expect(retryMatch(model,retryPlan(model),"摩动核 MNP-XH06 威远式")).toBe(true);
});
it("短编号还需核对品牌、后缀和配件",()=>{
  const item={brand:"Newage",name:"H63V Robot"};
  const plan=retryPlan(item);
  expect(retryMatch(item,plan,"NA H63V 变形玩具")).toBe(true);
  for(const t of ["NA H63V 断路器","NA H63VC","H63V","NA H63V H63C","NA H63V 支架"])
    expect(retryMatch(item,plan,t)).toBe(false);
});
it("厂商货号只采信唯一归属、单规格",()=>{
  const row={kit:"a",variants:[{sku:"FG153"}]};
  const item={id:"a",brand:"寿屋",name:"GOURAI 2"};
  const plan=retryPlan(item,skuMap([row,row]));
  expect(retryMatch(item,plan,"寿屋 FG153 现货")).toBe(true);
  expect(retryMatch(item,plan,"寿屋 FG153 JK039")).toBe(false);
  expect(skuMap([row,{...row,kit:"b"}]).size).toBe(0);
  expect(skuMap([{...row,variants:[...row.variants,...row.variants]}]).size).toBe(0);
});
it("精简机体名仍检查等级、比例、异版和尾码",()=>{
  const item={brand:"万代",name:"HG 1/144 寒地型吉姆 RGM-79D",grade:"HG"};
  const plan=retryPlan(item);
  expect(retryMatch(item,plan,"万代 HGUC 寒地型吉姆")).toBe(true);
  for(const t of ["万代 RG 寒地型吉姆","万代 HG 1/100 寒地型吉姆","万代 HG 寒地型吉姆 武斗版","万代 HG 寒地型吉姆 RGM-79G"])
    expect(retryMatch(item,plan,t)).toBe(false);
});
it("资料页按原链接和全名拆分人民币定价、现货、附件和预售",()=>{
  const model={...kit,sourceUrl:"https://www.hpoi.net/hobby/123"};
  const row={url:model.sourceUrl,title:model.name,list:"679人民币",offer:["淘宝预售 展示盒 69元包邮","淘宝预售 679元包邮"]};
  expect(catalogCny(model,row)).toEqual([["资料定价","679"]]);
  expect(catalogCny(model,{...row,list:"900日元",offer:["淘宝现货 345元包邮"]})).toEqual([["资料页现货标价","345"]]);
  expect(catalogCny(model,{...row,url:row.url+"4"})).toEqual([]);
  expect(catalogCny(model,{...row,title:title})).toEqual([]);
});
it("验证页中断，详情下架可换链接，成功后同日不重复",async()=>{
  await expect(searchCards(async()=>"<title>安全验证</title>","a")).rejects.toThrow();
  const found:Record<string,unknown[]>={};
  const calls:string[]=[];
  const args={
    read:(f:string)=>found[f]||[],save:(f:string,v:unknown[])=>{found[f]=v;},
    reserved:()=>false,order:[{kit,tier:"日"}],state:{domestic:{x:{}}},today:dayOf(Date.now()),limit:2,skus:new Map(),
    get:async(url:string)=>{
      calls.push(url);
      if(url.includes("search"))return [1,2].map(n=>'<a href="/goods_'+n+'.html"><h4>'+title+'</h4></a>').join("");
      if(url.includes("_1."))throw Error("HTTP 404");
      return '<meta property="product:price:amount" content="358"><meta property="product:price:currency" content="CNY"><article><div info><h1>'+title+'</h1><p><i>店铺：模型店</i><i>商城：淘宝</i></p><em><i>在售价</i><b p>358</b></em></div></article>';
    }
  };
  await retryMissing(args);
  await retryMissing(args);
  expect(calls).toHaveLength(3);
  expect(found["retry-records.json"]).toEqual([expect.objectContaining({referenceCents:35800,hits:2})]);
});
