import {it, expect} from "vitest";
import {matcher,inspectDeal,windowStart,listings} from "../../scripts/lib/price-history.mjs";
import {sameTitle} from "../../scripts/lib/price-tiers.mjs";

const kit={id:"one",name:"HG 1/144 高达 F91",brand:"万代",grade:"HG"};
const title="万代 HG 1/144 高达 F91";
const url="https://www.smzdm.com/p/123456789/";
const row={title,url,kit:kit.id,amount:"129元（需用券）"};
const now=Date.parse("2026-12-22T19:00+08:00");
function page(datePublished:string,price="129",name=title,priceCurrency="CNY"){
  return '<script type="application/ld+json">'+JSON.stringify({"@graph":[
    {"@type":"Product",name,offers:{url,price,priceCurrency,seller:{name:"测试商店"}}},
    {"@type":"Article",headline:name+" 好价爆料",datePublished,mainEntityOfPage:{"@id":url}}
  ]})+'</script>';
}
it("北京滚动年窗口含当天，拒绝未来和缺时区",()=>{
  expect(windowStart("2024-02-29")).toBe("2023-03-01");
  expect(windowStart("2026-12-22")).toBe("2025-12-23");
  expect(inspectDeal(row,page("2025-12-22T16:00Z"),now)).toMatchObject({amount:"129",kit:"one"});
  for(const d of ["2025-12-22T15:59Z","2026-12-23T00:00+08:00","2026-11-28"])
    expect(inspectDeal(row,page(d),now).reason).toBeTruthy();
});
it("拒收异价、异版、外币、跳转来源及验证页",()=>{
  const date="2026-05-20T00:30Z";
  for(const html of [page(date,"12"),page(date,"129",title+" 特别版"),page(date,"129",title,"USD"),
    page(date).replace(url,"https://example.com/"),"安全验证"])
    expect(inspectDeal(row,html,now).reason).toBeTruthy();
  expect(listings('<div class="card-youhui-r"><a class="cy-title" href="'+url+'">'+title+'</a><a class="cy-price">129元</a></div>')).toMatchObject([{title,url,amount:"129元"}]);
});
it("同名歧义、手办套组、未启动版及充电周边不计入单品",()=>{
  expect(matcher([kit],[])(title)).toBe("one");
  expect(matcher([kit,{...kit,id:"two"}],[])(title)).toBeUndefined();
  for(const extra of [" 1号机&2号机 手办套组"," 未启动模式"," 充电中心"," 小夜灯"])
    expect(sameTitle(kit,title+extra)).toBe(false);
});
