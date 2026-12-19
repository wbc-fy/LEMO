import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { dailyPrices, priceSeries, trendIds } from "../src/lib/kitPrices";

const quote = (hour:number,jd:number,taobao=0)=>({kit:"a",hour,jd,taobao,pinduoduo:0});
describe("模型每日最低价",()=>{
  it("走势按同款连续日判定，排除同日重复、空值、断档及窗口外记录",()=>{
    const now = 2416;
    const a = quote(now,100);
    const b = {...quote(now-24,200),kit:"b"};
    expect(trendIds([a,b,quote(now-48,150),quote(now-24,0),quote(now+1,50),
      quote(now-89*24,150),quote(now-90*24,160)],now)).toEqual([]);
    expect(trendIds([a,a,quote(now-24,0,100),b],now)).toEqual(["a"]);
  });
  it("北京时间零点换日，旧小时记录按平台取最低，忽略空值与未来报价",()=>{
    const data = [quote(40,300),quote(16,110,90),quote(15,100),quote(14,120),quote(18,80,100),
      quote(41,1),quote(12,0),{...quote(16,1),kit:"b"}];
    expect(dailyPrices(data,40)).toEqual([quote(40,300),quote(16,80,90),{...quote(16,1),kit:"b"},quote(-8,100)]);
  });

  it("综合和分平台分别与前一日最低价比较，缺日不补价，窗口首日也计算涨跌",()=>{
    const rows = dailyPrices([quote(15,10000),quote(16,13000,9000),quote(18,12000),quote(64,6000)],64);
    const points = priceSeries(rows,64,3,"all");
    expect(points.map(p=>p.hour)).toEqual([16,64]);
    expect(points[0].move).toEqual({trend:-1,amount:"-10.00",percent:"-10.00%"});
    expect(points[1].move).toBeNull();
    expect(priceSeries(rows,64,3,"jd")[0].move?.percent).toBe("+20.00%");
    expect(priceSeries(rows,64,3,"taobao")[0].move).toBeNull();
    expect(priceSeries(rows,64,3,"pinduoduo")).toEqual([]);
  });

  it("按规格查库存、排除定金、同店去重并取多店最低，失败的平台不写零价",()=>{
    const saved:unknown[] = [];
    const calls:string[] = [];
    const sources = ["1","2","3","4","5","6","7"].map(sku=>({
      getString:(k:string)=>({platform:sku==="7"?"jd":"taobao",kit:"a",item:sku==="2"?"1":sku,sku}[k]),
    }));
    runInNewContext(readFileSync("backend/pb_hooks/kit-prices.pb.js","utf8"),{
      routerAdd:(method:string,path:string)=>expect([method,path]).toEqual(["GET","/api/lemo/kit-dealers"]),
      cronAdd:(name:string,_time:string,run:()=>void)=>{if(name==="kit_prices_daily"){expect(_time).toBe("5 19 * * *");run();}},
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
