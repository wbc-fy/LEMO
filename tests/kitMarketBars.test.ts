import { it, expect } from "vitest";
import { bars } from "../src/lib/kitMarketBars";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";

const base = Date.UTC(2024,11,29)/3600000-8;
const rows = [100,130,120,150,110].map((cents,i)=>({hour:base+i*24,cents,count:3,comparable:i>0}));
const today = rows[4].hour;

it("北京时间周一分周，跨年分月分年，开高低收不补价",()=>{
  expect(bars(rows,"周线",today,0).points[1]).toMatchObject({days:4,open:130,high:150,low:110,close:110,change:10});
  for(const p of ["月线","年线"] as const){
    const points = bars(rows,p,today,0).points;
    expect(points.map(b=>b.days)).toEqual([3,2]);
    expect(points[1]).toMatchObject({open:150,close:110});
  }
  expect(bars(rows,"日线",today,2).points).toHaveLength(2);
});

it("缺日、缺样本、换店不跨期计算涨跌",()=>{
  for(const r of [rows.filter((_,i)=>i!==3),rows.map((v,i)=>i===3?{...v,cents:0,count:2}:v),
    rows.map((v,i)=>i===4?{...v,comparable:false}:v)]){
    expect(bars(r,"日线",today,365).points.at(-1)?.change).toBeNull();
    expect(bars(r,"周线",today,365).points.at(-1)?.change).toBeNull();
  }
});

it("公开行情限制型号路径、隐藏来源、拒绝错款及伪造样本量",()=>{
  const kit="a".repeat(15);
  let listed=true;
  let data:unknown={kit,days:[{...rows[0],shop:"private"}]};
  let handler!:(e:unknown)=>unknown;
  runInNewContext(readFileSync("backend/pb_hooks/kit-market.pb.js","utf8"),{
    routerAdd:(_:string,_url:string,fn:typeof handler)=>{handler=fn;},
    $app:{findRecordsByFilter:(_collection:string,_filter:string,_sort:string,_limit:number,_offset:number,params:{id:string})=>
      listed && params.id===kit ? [{getString:()=>""}] : []},
    $os:{getenv:()=>"dir",readFile:()=>JSON.stringify(data)},toString:String,
  });
  const request=(id:string)=>handler({requestInfo:()=>({query:{kit:id}}),json:(status:number,body:unknown)=>({status,body})});
  expect(request(kit)).toEqual({status:200,body:{days:[rows[0]]}});
  listed=false;
  expect(request(kit)).toEqual({status:200,body:{days:[]}});
  listed=true;
  expect(request("../")).toMatchObject({status:400});
  expect(request("b".repeat(15))).toMatchObject({status:503});
  data={kit,days:[{...rows[0],count:2}]};
  expect(request(kit)).toMatchObject({status:503});
});
