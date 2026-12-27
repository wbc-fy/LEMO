import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

test("固定行情仅公开日汇总，缺报不回填且不允许路径穿越", async t => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-market-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const {api,superuser} = await startPocketBase(t, {LEMO_PRICE_DIR:dir});
  const kit = "bandai002316367";
  const url = "/api/lemo/kit-market?kit=";
  assert.equal((await api.request("GET",url+"..")).status,400);
  assert.deepEqual((await api.request("GET",url+kit)).body.days,[]);
  const day = {hour:480016,count:3,cents:12300,comparable:false};
  const path = join(dir,"market-"+kit+".json");
  await writeFile(join(dir,"reference-"+kit+".json"),
    JSON.stringify({kit,days:[{...day,count:1,comparable:true,shop:"private"}]}));
  assert.deepEqual((await api.request("GET",url+kit)).body,{days:[{...day,count:1}],reference:true});
  const master = await superuser.get("kits",kit);
  const edition = Object.fromEntries(["brand","name","productNo","version","grade","scale","productType"]
    .map(key => [key,master[key] || ""]));
  const writeQuote = row => writeFile(join(dir,"reference-"+kit+".json"),
    JSON.stringify({kit,edition:row,days:[{...day,count:1}]}));
  await writeQuote(edition);
  assert.deepEqual((await api.request("GET",url+kit)).body,{days:[{...day,count:1}],reference:true});
  await superuser.update("kits",kit,{sourceUrl:""});
  assert.deepEqual((await api.request("GET",url+kit)).body,{days:[]});
  await superuser.update("kits",kit,{sourceUrl:master.sourceUrl});
  await writeQuote({...edition,version:"其他版本"});
  assert.deepEqual((await api.request("GET",url+kit)).body,{days:[]});
  await writeQuote({...edition,scale:"1/999"});
  assert.deepEqual((await api.request("GET",url+kit)).body,{days:[]});
  await writeQuote({name:master.name});
  assert.equal((await api.request("GET",url+kit)).status,503);
  const absent = "missing00000000";
  await writeFile(join(dir,"reference-"+absent+".json"),
    JSON.stringify({kit:absent,edition,days:[{...day,count:1}]}));
  assert.deepEqual((await api.request("GET",url+absent)).body,{days:[]});
  await writeFile(path,JSON.stringify({kit,days:[{...day,shop:"private"}]}));
  const response = await api.request("GET",url+kit);
  assert.equal(response.status,200);
  assert.deepEqual(response.body.days,[day]);
  await writeFile(path,JSON.stringify({kit,days:[{...day,count:1}]}));
  assert.equal((await api.request("GET",url+kit)).status,503);
});

test("浏览器报价需本人提交，审核前不可见，定金不公开为现货",async t=>{
  const { api, superuser }=await startPocketBase(t);
  const pw=randomBytes(18).toString("hex");
  const account=await superuser.create("users",{handle:"quote_test",name:"采价",password:pw,passwordConfirm:pw,verified:true});
  const member=await api.signIn("users",account.handle,pw);
  const col="kit_quote_reviews";
  const sample={kit:"bandai002316367",ownerId:account.id,platform:"taobao",kind:"deposit",item:"12345",
    title:"预订 MG 自由高达 2.0",variant:"1/100",shop:"测试经销商",ship:"2027年3月",cents:2700,status:"pending"};
  const path="/api/lemo/kit-dealers?kit="+sample.kit;
  const rows=async()=>{const r=await api.request("GET",path);assert.equal(r.status,200);return r.body.rows;};
  for (const [client,patch] of [[api,{}],[member,{ownerId:"unknown"}],[member,{status:"approved"}],
    [member,{item:"https://invalid"}],[member,{kind:"stock",ship:""}],[member,{cents:0}]]) {
    const response=await client.tryCreate(col,{...sample,...patch});
    assert.ok([400,403,404].includes(response.status),String(response.status));
  }
  const entry=await member.create(col,sample);
  assert.equal((await member.tryCreate(col,sample)).status,400);
  assert.ok([400,403,404].includes((await member.tryUpdate(col,entry.id,{status:"approved"})).status));
  assert.deepEqual(await rows(),[]);
  assert.deepEqual(await member.list(col,""),[]);
  await superuser.update(col,entry.id,{status:"approved"});
  const published=await rows();
  assert.equal(published.length,1);
  assert.equal(published[0].preorder.deposit,2700);
  assert.equal(published[0].preorder.ship,sample.ship);
  assert.equal(published[0].ownerId,undefined);
  assert.equal(published[0].url,"https://item.taobao.com/item.htm?id=12345");
  for(const platform of ["jd","pinduoduo"]) {
    const stock=await member.create(col,{...sample,platform,title:"MG 自由高达",ship:"",kind:"stock",cents:22700});
    await superuser.update(col,stock.id,{status:"approved"});
  }
  const verified=await rows();
  assert.equal(verified.filter(x=>!x.preorder).length,2);
  assert.ok(verified.some(x=>x.url==="https://mobile.yangkeduo.com/goods.html?goods_id=12345"));
  assert.ok(verified.some(x=>x.url==="https://item.m.jd.com/product/12345.html"));
});
