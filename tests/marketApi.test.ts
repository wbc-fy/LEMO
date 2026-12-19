import { expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pdd, sign } from "../scripts/lib/pdd-prices.mjs";
import { runHour, sample } from "../scripts/lib/market-feed.mjs";
import { targets } from "../scripts/lib/kit-market.mjs";

const target = targets[0];
const title = target.query + " 现货";
const env = {PDD_CLIENT_ID:"client",PDD_CLIENT_SECRET:"secret",PDD_PID:"1_2"};
const goods = {goods_name:title, goods_sign:"abc", mall_id:12, min_group_price:23456};
const row = {title,item:"abc",shop:"12",cents:23456};
const rule = {...row,kit:target.kit,platform:"pinduoduo",floor:10000,singleStock:true,expires:"2099-01-01"};
const ready = async()=>true;
function mock(...responses:unknown[]) {
  const request = vi.fn(async (_url:unknown, init?:RequestInit)=>Response.json(responses.shift()));
  return {client:pdd(env,request,async()=>{}),request};
}

it("签名按键排序，缺少推广位不发请求，备案链接仅单独生成",async()=>{
  expect(sign({b:"y",a:"x"},"secret")).toBe("7BC531AF85CC03D24608E14456F2317A");
  const {client,request} = mock({authority_query_response:{bind:0}},
    {rp_promotion_url_generate_response:{url_list:[{url:"https://mobile.yangkeduo.com/example"}]}});
  expect(()=>pdd({...env,PDD_PID:""},request)).toThrow("PDD_PID");
  expect(await sample({pinduoduo:client},[target],[])).toEqual([{platform:"pinduoduo",reason:"待授权备案"}]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(await client.authorize()).toContain("yangkeduo");
  expect(String(request.mock.calls[1][1]?.body)).toContain("channel_type=10");
});

it("只复核去重的整盒候选，按分取拼团价，不重复扣券", async()=>{
  const list = [goods,goods,...["预售","定金","强袭","水贴","无货","多规格"].map(s=>({...goods,goods_sign:s,goods_name:title+s}))];
  const {client,request} = mock({goods_search_response:{goods_list:list,search_id:"abc"}},
    {goods_detail_response:{goods_details:[{...goods,coupon_discount:200}]}});
  expect(await client.collect(target)).toEqual([row]);
  expect(request).toHaveBeenCalledTimes(2);
  for (const [,init] of request.mock.calls) {
    expect(init?.method).toBe("POST");
    expect(String(init?.body)).toContain("pid=1_2");
    expect(String(init?.body)).not.toContain("secret");
  }
  expect(String(request.mock.calls[0][1]?.body)).toContain("sort_type=3");
  expect(String(request.mock.calls[1][1]?.body)).toContain("goods_sign=abc");
});

it("拒绝错品、变价、缺货和备案异常，错误不泄露上游响应",async()=>{
  for (const diff of [{goods_sign:"other"},{mall_id:13},{min_group_price:100},{stock:0},{goods_desc:"预定"}]) {
    const {client} = mock({goods_search_response:{goods_list:[goods]}},
      {goods_detail_response:{goods_details:[{...goods,...diff}]}});
    expect(await client.collect(target)).toEqual([{reason:expect.any(String)}]);
  }
  const {client} = mock({error_response:{sub_code:"60001",sub_msg:"secret"}});
  await expect(client.ready()).rejects.toThrow(/^待授权备案$/);
});

it("各渠道独立，过期、未核实、低于下限和变更标题均不发布",async()=>{
  const providers = {jd:{ready:async()=>{throw Error("secret")}},pinduoduo:{ready,collect:async()=>[row]}};
  for (const diff of [{expires:"2000-01-01"},{singleStock:false},{floor:25000},{title:"旧标题"},{}]) {
    const rows = await sample(providers,[target],[{...rule,...diff}]);
    expect(rows[0]).toEqual({platform:"jd",reason:"渠道不可用"});
    expect(rows[1]).toMatchObject({confirmed:!Object.keys(diff).length});
  }
});

it("试采隔离、整点重启去重、按平台保存日低、跨日清零且不续用旧价",async()=>{
  const dir = await mkdtemp(join(tmpdir(),"lemo-api-"));
  try {
    let hour = 38;
    const clock = ()=>hour*3600000;
    const providers = {pinduoduo:{ready,collect:async()=>[{...row,cents:20000+hour}]}};
    const run = (live=true)=>runHour(dir,providers,[target],{live,watch:true},clock);
    const snapshot = join(dir,"api-16.json");
    await run(false);
    await expect(readFile(snapshot)).rejects.toMatchObject({code:"ENOENT"});
    await writeFile(join(dir,"approved.json"),JSON.stringify([rule]));
    await run();
    expect(await run()).toBeUndefined();
    hour++;
    await run();
    expect(JSON.parse(await readFile(snapshot,"utf8")).offers).toEqual([{kit:target.kit,platform:"pinduoduo",cents:20038}]);
    hour++;
    const all = ["jd","taobao","pinduoduo"];
    const clients = Object.fromEntries(all.map((p,i)=>[p,{ready,collect:async()=>[{...row,cents:21000+i}]}]));
    await writeFile(join(dir,"approved.json"),JSON.stringify(all.map(platform=>({...rule,platform}))));
    await runHour(dir,clients,[target],{live:true,watch:true},clock);
    const next = JSON.parse(await readFile(join(dir,"api-40.json"),"utf8"));
    expect(next.offers.map((o:typeof row)=>o.cents)).toEqual([21000,21001,21002]);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
