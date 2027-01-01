import { expect, it } from "vitest";
import { catalogCandidates, mergeCandidates, KIT_PAGE_SIZE } from "@/lib/api/kits/search";
import { orderLibrary } from "@/lib/kitDiscovery";
import { acknowledge, emptyWatch, watchUpdates } from "@/lib/kitWatch";

const common = {id:"sitefixture0001",name:"公开款",brand:"甲厂",releaseDate:"2026-01-01"};
const local = {...common,id:"kit:"+common.id,name:"特别款",releaseDate:"2026-03-01"};
const other = {...common,id:"sitefixture0002",name:"另一款",releaseDate:"2026-02-01"};
const opts = {keyword:"",trend:false,brand:"甲厂",grade:"",scale:""};
const taste = {seed:1,owned:new Set<string>(),watch:emptyWatch,now:Date.UTC(2026,0,1)};
const combined = mergeCandidates(catalogCandidates([common,other],opts),catalogCandidates([local],opts));

it("两库同号独立，产品线合计后全局排序，缺价款不借用同号报价",()=>{
  expect(combined.lines.reduce((sum,[,n])=>sum+n,0)).toBe(3);
  const order = (sort:"new"|"old"|"low"|"high") => orderLibrary(combined.facets,sort,taste,
    {[local.id]:100,[other.id]:200}).map(k=>k.id);
  expect(order("new")).toEqual([local.id,other.id,common.id]);
  expect(order("old")).toEqual([common.id,other.id,local.id]);
  expect(order("low")).toEqual([local.id,other.id,common.id]);
  expect(order("high")).toEqual([other.id,local.id,common.id]);
});

it("合并后只有一个分页序列，精确命中压过另一库的推荐",()=>{
  const large = Array.from({length:KIT_PAGE_SIZE},(_,i)=>({...common,id:String(i)}));
  const publicIndex = catalogCandidates(large,opts);
  const site = catalogCandidates([local],opts);
  const {facets} = mergeCandidates(publicIndex,site);
  expect(facets.slice(0,KIT_PAGE_SIZE)).toContainEqual(local);
  expect(facets.slice(KIT_PAGE_SIZE)).toHaveLength(1);
  expect(new Set(facets.map(k=>k.id)).size).toBe(KIT_PAGE_SIZE+1);
  expect(mergeCandidates({...publicIndex,kind:"suggested"},site).facets).toEqual([local]);
  expect(mergeCandidates(publicIndex,{...site,kind:"similar"}).facets).toEqual(publicIndex.facets);
});

it("品牌关注仅提醒新出现的授权型号，确认后不重复提醒",()=>{
  const watch = {...emptyWatch,brands:[{name:common.brand,seen:[common.id]}]};
  const rows = [common,local];
  const first = watchUpdates(watch,rows,"2026-03-01");
  expect(first.fresh).toEqual([local]);
  expect(watchUpdates(acknowledge(watch,first),rows,"2026-03-01").fresh).toEqual([]);
  expect(watchUpdates(watch,[common],"2026-03-01").fresh).toEqual([]);
});

it("同级匹配用统一分数，精确名称优先于另一目录的部分匹配",()=>{
  const query = {...opts,keyword:"银河龙"};
  const exact = {...local,name:query.keyword};
  const weak = {...common,name:"银河龙扩展组件"};
  const result = mergeCandidates(catalogCandidates([weak],query),catalogCandidates([exact],query));
  expect(result.facets.map(row=>row.id)).toEqual([exact.id,weak.id]);
});
