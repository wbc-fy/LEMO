import { expect, it } from "vitest";
import { orderSite, searchSite, siteVersions, type LibraryQuery } from "@/features/kits/siteListing";
import { emptyWatch } from "@/lib/kitWatch";
import { recommendKits } from "@/lib/kitRecommendations";
import { catalogCandidates } from "@/lib/api/kits/search";

const a = {id:"kit:sitefixture0001",name:"联验机甲",brand:"联验厂",machineCode:"UV-12",jan:"1234567890123",releaseDate:"2025-01-02"};
const b = {id:"kit:sitefixture0002",name:"专属机甲",brand:"联验厂",machineCode:"UV-12",aliases:"特装原型",releaseDate:"2024-10-02"};
const c = {id:"kit:sitefixture0003",name:"未定价",brand:"其他厂"};
const rows = [b,c,a];
const query:LibraryQuery = {keyword:"",line:"",grade:"",scale:"",brand:"",sort:"",trend:false};
const taste = {now:Date.UTC(2026,0,20),watch:emptyWatch,owned:new Set<string>(),seed:21};
const ids = (sort:LibraryQuery["sort"]) => orderSite(rows,{...query,sort},taste,{
  amounts:{[a.id]:16800,[b.id]:6400,[c.id.slice(4)]:1},labels:{},
}).items.map(k=>k.id);

it("本站复用目录检索，条码、别名和精确空结果均按可见版本统计",()=>{
  expect(searchSite(rows,a.jan,false,0).items.map(k=>k.id)).toEqual([a.id]);
  expect(searchSite(rows,b.aliases,true,0).items.map(k=>k.id)).toEqual([b.id]);
  expect(searchSite(rows,"没有的型号",true,0).items).toEqual([]);
});

it("预算报价只与本站完整编号关联，分页前筛选",()=>{
  const quote = {hour:100,jd:16800,pinduoduo:0,taobao:0};
  const filter = {keyword:"",budget:{min:0,max:20000}};
  const {items} = searchSite(rows,"200元以内",false,100,filter,[{...quote,kit:a.id},{...quote,kit:b.id.slice(4)}]);
  expect(items).toEqual([{id:a.id,title:expect.stringContaining("168.00")}]);
});

it("发布时间、价格支持双向排序，缺价或只有共享报价的款式排在最后",()=>{
  expect(ids("new")).toEqual([a.id,b.id,c.id]);
  expect(ids("old")).toEqual([b.id,a.id,c.id]);
  expect(ids("low")).toEqual([b.id,a.id,c.id]);
  expect(ids("high")).toEqual([a.id,b.id,c.id]);
});

it("热门只取已授权交集，绝不以同号共享条目填补，默认浏览沿用原推荐器",()=>{
  const hot = {...query,trend:true};
  expect(orderSite(rows,hot,taste,undefined,[b.id.slice(4),a.id]).items.map(k=>k.id)).toEqual([a.id]);
  expect(()=>orderSite(rows,hot,taste)).toThrow("热门趋势暂不可用");
  expect(orderSite(rows,query,taste).items.map(k=>k.id)).toEqual(
    recommendKits(catalogCandidates(rows,query).facets,taste).map(k=>k.id));
});

it("同机体版本与相关款去重，无机体编号时不会把其他空号归为同款",()=>{
  const links = rows.map(k=>({id:k.id,title:k.name}));
  expect(siteVersions(a,rows,links)).toEqual({siblings:[links[0]],related:[links[1]]});
  expect(siteVersions(c,rows,links).siblings).toEqual([]);
});
