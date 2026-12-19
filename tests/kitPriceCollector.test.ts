import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { targets, blocked, product, extract, matches } from "../scripts/lib/kit-market.mjs";

const title="BANDAI万代模型 MG 1/100 自由高达 Ver.2.0/Gundam";
const sample={title,body:"现货 加入购物车",multi:false,prices:["¥ 189.90"]};

it("仅接受对应平台商品页，移除推广和跳转参数",()=>{
  expect(product("jd","https://item.jd.com/12187292857.html")).toBe("https://item.m.jd.com/product/12187292857.html");
  expect(product("taobao","https://item.taobao.com/item.htm?id=99&ref=abc")).toBe("https://item.taobao.com/item.htm?id=99");
  expect(product("pinduoduo","https://mobile.yangkeduo.com/goods.html?goods_id=123&source=ad")).toBe("https://mobile.yangkeduo.com/goods.html?goods_id=123");
  expect(product("jd","https://item.jd.com.example.com/12.html")).toBeUndefined();
  expect(product("taobao","https://item.jd.com/12.html")).toBeUndefined();
});

it("区分强袭、自由、整盒和周边，登录遮价及区间价不入库",()=>{
  expect(matches(targets[0],title)).toBe(true);
  for (const part of ["支架","水贴","预定","强袭","MGEX","限定"]) expect(matches(targets[0],title+part)).toBe(false);
  expect(blocked("https://item.m.jd.com/","¥2?? 登录查看价格")).toBe("需登录");
  expect(blocked("https://mobile.yangkeduo.com/","手机登录")).toBe("需登录");
  expect(blocked("https://mobile.yangkeduo.com/search_result.html","系统繁忙\n请稍后再试")).toBe("平台繁忙");
  expect(blocked("https://s.taobao.com/","安全验证")).toBe("访问受限");
  for (const platform of ["jd","taobao","pinduoduo"]) {
    expect(extract(targets[0],platform,sample)).toEqual({cents:18990});
    for (const prices of [[],["0"],["¥10起"],["¥2??"],["20","189"],["100-200"]]) {
      expect(extract(targets[0],platform,{...sample,prices})).toHaveProperty("reason");
    }
    expect(extract(targets[0],platform,{...sample,body:"无货"})).toHaveProperty("reason");
  }
  expect(extract(targets[0],"taobao",{...sample,multi:true})).toHaveProperty("reason");
  expect(extract(targets[0],"pinduoduo",{...sample,body:"立即购买 选择规格"})).toHaveProperty("reason");
});

it("快照合并同一天多平台最低价，跳过过期和非法报价，重复导入不写库",()=>{
  const kit=targets[0].kit;
  const offers=[{kit,platform:"jd",cents:18000},{kit,platform:"jd",cents:16000},
    {kit,platform:"taobao",cents:20000},{kit,platform:"pinduoduo",cents:-1}];
  const record:Record<string,unknown>={jd:17500,pinduoduo:19500};
  let writes=0;
  const tx={
    findRecordsByFilter:()=>[{getInt:(k:string)=>record[k],set:(k:string,v:unknown)=>{record[k]=v;}}],
    save:()=>writes++,
  };
  const app={runInTransaction:(fn:(t:typeof tx)=>void)=>fn(tx)};
  const load=runInNewContext(readFileSync("backend/pb_hooks/_kitprices.js","utf8")+"\nmodule.exports.importFeed",{
    module:{},toString:String,$os:{readFile:(path:string)=>{
      if (path.endsWith("api-16.json")) return JSON.stringify({hour:16,offers:[{kit,platform:"pinduoduo",cents:19000}]});
      if (!path.endsWith("all-16.json")) throw Error();
      return JSON.stringify({hour:16,offers});
    }},
  });
  load(app,".",41);
  expect(writes).toBe(0);
  load(app,".",25);
  load(app,".",26);
  expect(writes).toBe(2);
  expect(record).toEqual({kit,hour:16,jd:16000,pinduoduo:19000,taobao:20000});
});

it("经销商只读接口只返回当天同款、合规平台链接和展示字段",()=>{
  const kit=targets[0].kit;
  const base={kit,shop:"模型店",label:"优惠价",referenceCents:2700,preorder:{deposit:2700,private:"隐私"},url:"https://tao.hooos.com/goods_123.html"};
  const read=runInNewContext(readFileSync("backend/pb_hooks/_kitprices.js","utf8")+"\nmodule.exports.dealers",{
    module:{},toString:String,$os:{readFile:(path:string)=>JSON.stringify({version:3,hour:16,references:path.includes("guides-") ?
      [base,{...base,kit:"other"},{...base,url:"javascript:alert(1)"},{...base,reason:"待确认"}] :
      [{...base,platform:"jd",url:"https://item.m.jd.com/product/123.html"},{...base,platform:"jd",url:"https://item.m.jd.com.evil/product/123.html"}]})},
  });
  expect(read(".",40,kit)).toEqual([]);
  const rows=read(".",16,kit);
  expect(rows).toHaveLength(2);
  expect(rows[0].preorder).toEqual({deposit:2700,total:0,balance:0,ship:""});
  expect(rows[1].platform).toBe("jd");
  expect(extract(targets[0],"jd",{...sample,body:"预订 立即购买"})).toHaveProperty("reason");
});

it("审核任务仅合并当天已通过的现货，不混入定金、尾款和错标预售",()=>{
  const kit=targets[0].kit;
  const store=runInNewContext(readFileSync("backend/pb_hooks/_reviewprices.js","utf8")+"\nmodule.exports", {module:{}});
  const rows=[["stock",23500,"整盒"],["stock",22700,"整盒"],["stock",1200,"预订定金"],
    ["deposit",2700,"预订"],["balance",3000,"尾款"],["total",19000,"全款"]].map(([kind,cents,title])=>({
      getString:(key:string)=>({kit,shop:"模型店",variant:"标准版",kind,title,platform:"taobao"} as Record<string,unknown>)[key]||"",
      getBool:()=>false,getInt:()=>cents,
    }));
  const merged:unknown[]=[];
  store.publish({findRecordsByFilter:(_:unknown,filter:string)=>{
    expect(filter).toContain("status='approved'");
    expect(filter).toContain("created < {:end}");
    return rows;
  }},25,{merge:(_:unknown,...args:unknown[])=>merged.push(args)});
  expect(merged).toEqual([[16,kit,{taobao:22700}]]);
});
