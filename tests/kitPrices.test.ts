import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { latestPlatformPrices, dailyPrices, priceSeries } from "../src/lib/kitPrices";

const quote = (hour:number,jd:number,taobao=0)=>({kit:"a",hour,jd,taobao,pinduoduo:0});
describe("模型每日最低价",()=>{
  it("各平台按最新有效时点展示，零点换日、七天边界和超出图表窗口不回填",()=>{
    const now = 2416;
    const data = [quote(now-1,300),quote(now-2,100),quote(now,0,-1),
      quote(now+1,1),quote(now-7*24,0,80),{...quote(16,0),pinduoduo:40}];
    expect(latestPlatformPrices(data, now)).toEqual([
      {market:"pinduoduo",cents:40,date:"1970-01-02",status:"已过期"},
      {market:"taobao",cents:80,date:"1970-04-05",status:"7天前采集"},
      {market:"jd",cents:300,date:"1970-04-11",status:"昨日采集"},
    ]);
    expect(latestPlatformPrices([quote(now,50)],now)[0]).toEqual({market:"pinduoduo"});
    expect(latestPlatformPrices([quote(now,50)],now)[2].status).toBe("今日采集");
    expect(priceSeries(dailyPrices(data,now),now,1,"all")).toEqual([]);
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
