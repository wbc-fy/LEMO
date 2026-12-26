import { expect, it } from "vitest";
import { accessCheck, parseGuide, shortlist, review, preorderInfo } from "../scripts/lib/kit-guides.mjs";
import { targets } from "../scripts/lib/kit-market.mjs";

const html = `<meta property="product:price:amount" content="199.5">
<meta property="product:price:currency" content="CNY">
<article><div info><h1>现货 和模线 超限零点 第三弹 拳击手BAKI 巴奇 拼装模型</h1>
<p><i>店铺：模型店</i><i>商城：淘宝</i></p>
<em><b p>199.50</b><i>优惠价</i></em><em><b o>300</b><i>原价</i></em></div></article>
<div><em><b p>1</b><i>低价</i></em></div>`;
const target = targets.find((t:{kit:string})=>t.kit==="cnmodel00000004");

it("只取主商品的参考价，不生成正式快照金额",()=>{
  const row=parseGuide(target,html);
  expect(row).toMatchObject({referenceCents:19950,shop:"模型店",label:"优惠价"});
  expect(row).not.toHaveProperty("cents");
});

it("拒绝其他平台、错版、配件、金额冲突和推荐位",()=>{
  for (const page of [html.replace("淘宝","天猫"),html.replace("现货","已售罄"),
    html.replace("巴奇","巴奇曜夜"),html.replace("拼装模型","配件"),
    html.replace("199.50","120"),html.replace("CNY","USD"),
    html.replace("优惠价","定金"),html.replace("info","other"),
    html.replace("b o","b p"),html.replace("199.50","199起")]){
    expect(parseGuide(target,page)).toHaveProperty("reason");
  }
});

it("固定导购按平台、店铺、标题绑定，拒绝改款和副标题定金",()=>{
  const pin = {mall:"天猫",shop:"模型店",title:"现货 和模线 超限零点 第三弹 拳击手BAKI 巴奇 拼装模型"};
  const page = html.replace("淘宝","天猫");
  expect(parseGuide(null,page,pin)).toMatchObject({referenceCents:19950,label:"优惠价"});
  for (const stale of [html,page.replace("模型店","新店"),page.replace("巴奇","黑色巴奇"),
    page.replace("</h1>","</h1><h2>预定定金</h2>")]) {
    expect(parseGuide(null,stale,pin)).toHaveProperty("reason");
  }
});

it("同一站点每轮检查一次规则，不明确时停止访问",async()=>{
  let calls=0;
  const check=accessCheck(async()=>{
    calls++;
    return "User-agent: *\nDisallow: /goods_";
  });
  expect(await check("https://example.org/goods_a")).toBe("站点限制自动访问");
  expect(await check("https://example.org/goods_b")).toBe("站点限制自动访问");
  expect(calls).toBe(1);
  const fail=accessCheck(async()=>{throw Error();});
  expect(await fail("https://example.org/")).toBe("无法读取站点规则");
});

it("在售价与优惠价分列，不把优惠当作无门槛在售价",()=>{
  const dual=html.replace("原价","在售价").replace('content="199.5"','content="300"');
  expect(parseGuide(target,dual)).toMatchObject({label:"在售价",referenceCents:30000,promoCents:19950});
  expect(parseGuide(target,dual.replace("300</b>","150</b>"))).toHaveProperty("reason");
});

it("价格升序仍可能乱序，重新排序并过滤天猫、配件、重复与外链",()=>{
  const card={title:"和模线 超限零点 拳击手 巴奇",market:"淘宝好物",price:"210",url:"https://tao.hooos.com/goods_1.html"};
  const low={...card,price:"195",url:card.url.replace("1.html","2.html")};
  expect(shortlist(target,[card,low,low,{...card,market:"天猫",url:card.url.replace("1.","3.")},
    {...card,title:card.title+"配件",url:card.url.replace("1.","4.")},
    {...card,url:"https://example.org/goods_1.html"}])).toEqual([low.url,card.url]);
});

it("混售、异版不取最低价，同店不同推广地址只计一次",()=>{
  const base={kit:"cnmodel00000004",title:"和模线 超限零点 拳击手 巴奇",shop:"店铺",label:"低价",referenceCents:16900};
  const rows=review([base,{...base,url:"另一地址"},{...base,title:base.title+" 塔斯提尔 孤影",referenceCents:6600},
    {...base,title:base.title+" 极限爆发版",referenceCents:13200},
    {...base,kit:"bandai002583176",title:"万代 MGEX 1/100 高达露娜扎古红蓝异端嫣红强袭自由高达2.0",referenceCents:24300}]);
  expect(rows.filter((r:{referenceCents?:number})=>r.referenceCents)).toEqual([base]);
});

it("预订金额分开标注，页面优惠截止日期不能当作出货时间",()=>{
  expect(preorderInfo("预订 定金30元 尾款170元 全款200元 预计2027年4月出货",3000))
    .toEqual({deposit:3000,balance:17000,total:20000,ship:"2027年4月"});
  expect(preorderInfo("预定 预计发货时间：2027年5月下旬",3000)).toEqual({ship:"2027年5月下旬"});
  expect(preorderInfo("预订 12月31日优惠结束",2700)).toEqual({});
  expect(preorderInfo("尾款专拍",9000)).toEqual({balance:9000});
  expect(preorderInfo("预定 定金10元抵50元",1000)).toEqual({});
  expect(preorderInfo("整盒现货",19900)).toBeUndefined();
  const page=html.replace("现货","定金预定");
  const parsed=parseGuide(target,page);
  expect(parsed).toMatchObject({preorder:{deposit:19950}});
  const row={kit:"cnmodel00000004",...parsed};
  expect(review([row,{...row,url:"另一地址"},{...row,preorder:{deposit:19950,ship:"2027年3月"}}])).toHaveLength(2);
  expect(parseGuide(target,page.replace("预定","预定已截单"))).toHaveProperty("reason");
});
