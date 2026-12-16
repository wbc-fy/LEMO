import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { series } from "../src/lib/kitPrices";

const quote = (hour:number,jd:number,taobao=0)=>({kit:"a",hour,jd,taobao,pinduoduo:0});
describe("模型行情",()=>{
  it("北京时间零点换日，综合最低按昨收计算，缺日不回填",()=>{
    const data = [quote(40,300),quote(16,110,90),quote(15,100),quote(14,120)];
    const daily = series(data,"all",3,40);
    expect(daily[1]?.move?.percent).toBe("-10.00%");
    expect(series(data,"jd",3,40)[1]?.move?.percent).toBe("+10.00%");
    expect(series(data,"taobao",3,40)[1]?.move).toBeNull();
    expect(series(data,"all",1,16)[0]?.price).toBe(90);
    expect(series(data.slice(0,1),"all",3,40)).toEqual([null,null,expect.objectContaining({move:null})]);
  });

  it("按规格查库存、排除定金、同店去重并取多店最低，失败的平台不写零价",()=>{
    const saved:unknown[] = [];
    const calls:string[] = [];
    const sources = ["1","2","3","4","5","6","7"].map(sku=>({
      getString:(k:string)=>({platform:sku==="7"?"jd":"taobao",kit:"a",item:sku==="2"?"1":sku,sku}[k]),
    }));
    runInNewContext(readFileSync("backend/pb_hooks/kit-prices.pb.js","utf8"),{
      cronAdd:(name:string,_time:string,run:()=>void)=>{if(name==="kit_prices_hourly")run();},
      __hooks:".", require:()=>({merge:(_:unknown,_hour:number,kit:string,prices:object)=>saved.push({kit,...prices})}),
      $os:{getenv:()=>"test"},
      $app:{findRecordsByFilter:()=>sources,findCollectionByNameOrId:()=>({}),save:(r:unknown)=>saved.push(r)},
      Record:class {set(k:string,v:unknown){Object.assign(this,{[k]:v});}},
      $http:{send:({url}:{url:string})=>{
        calls.push(url);
        const item=new URL(url).searchParams.get("num_iid");
        if (item==="7") throw new Error();
        return {statusCode:200,json:{item:{num_iid:item,skus:{sku:[
          {sku_id:"99",price:1,quantity:1},
          {sku_id:item,price:item==="1"?120:item==="3"?"89.90":1,quantity:item==="4"?0:1,
            properties_name:item==="5"?"预售定金":item==="6"?"尾款":""},
        ]}}}};
      }},
    });
    expect(calls).toHaveLength(6);
    expect(saved).toMatchObject([{kit:"a",taobao:8990}]);
    expect(saved[0]).not.toHaveProperty("jd");
  });
});
