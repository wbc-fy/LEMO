import assert from "node:assert/strict";
import { test } from "node:test";
import { communityStore } from "../../international/archive/store.mjs";
import { publicationReadFixture } from "./publication-read.test.mjs";

const path = "publication-like";
const empty = { liked:false, likes:0 };
const liked = { liked:true, likes:1 };
const other = { subject:"b".repeat(32), eligible:true, paused:false };

async function fixture(t) {
  const f = await publicationReadFixture(t,true,undefined,true);
  assert.equal(f.session.publicationLikes,true);
  const id = f.publish();
  f.source.register(other.subject);
  const call = (toggle=false,status=200) => f.request(path,{ id,toggle },status);
  const as = (actor,toggle=false,store=f.source) =>
    store.publicationInteraction(actor,"/v1/"+path,{ id,toggle },f.authority);
  const block = (actor,peer,blocked=true) => f.source.write("/v1/block",actor,{ subject:peer.subject,blocked });
  return { ...f,id,call,as,block };
}

test("图文点赞同时要求独立授权源和讨论能力",async t => {
  for (const [enabled,discussion] of [[false,true],[true,undefined],[true,false],[true,"true"]]) {
    const f = await publicationReadFixture(t,enabled,undefined,discussion);
    assert.equal(Object.hasOwn(f.session,"publicationLikes"),false);
    const id = f.publish();
    for (const toggle of [true,false]) await f.request(path,{ id,toggle },404);
  }
});

test("查询不写入，双账号仅见自己的选择，重开库与并发切换一致",async t => {
  const { call,as,viewer,database,request,id,relay } = await fixture(t);
  assert.deepEqual(await call(),empty);
  assert.deepEqual(await call(true),liked);
  assert.deepEqual(await call(),liked);
  assert.deepEqual(as(other),{ liked:false,likes:1 });
  assert.deepEqual(as(other,true),{ liked:true,likes:2 });
  const reopened = communityStore(database);
  try {
    assert.deepEqual(as(viewer,false,reopened),{ liked:true,likes:2 });
    assert.deepEqual(as(other,true,reopened),{ liked:false,likes:1 });
  } finally { reopened.close(); }
  assert.deepEqual(await call(true),empty);
  const results = await Promise.all(Array.from({ length:6 },() => call(true)));
  assert.equal(results.filter(row => row.liked).length,3);
  assert.deepEqual(await call(),empty);
  assert.deepEqual(await request("publication-engagement",{ id,comment:null }),{ items:{} });
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("作者与读者双向屏蔽后禁止读写，其他人的赞按可见范围统计",async t => {
  const { call,as,block,viewer,author } = await fixture(t);
  assert.deepEqual(as(other,true),liked);
  for (const [a,b] of [[viewer,other],[other,viewer],[author,other],[other,author]]) {
    block(a,b);
    assert.deepEqual(await call(),empty);
    block(a,b,false);
    assert.deepEqual(await call(),{ liked:false,likes:1 });
  }
  for (const [a,b] of [[viewer,author],[author,viewer]]) {
    block(a,b);
    await call(false,404);
    await call(true,404);
    block(a,b,false);
    assert.deepEqual(await call(),{ liked:false,likes:1 });
  }
});

test("拒绝冒用身份、旧会话、旧帖和私稿编号，撤权重投不继承点赞",async t => {
  const { call,id,session,author,relay,login,request,source,publish } = await fixture(t);
  await login();
  const data = { id,toggle:true };
  await request(path,data,401,{ "X-Lemo-Revision":session.revision });
  await request(path,data,401,{ "X-Lemo-Subject":other.subject });
  await request(path,data,403,{ Origin:"http://127.0.0.1:12001" });
  await request(path,{ ...data,actor:other.subject },400);
  await request(path,{ id },400);
  for (const toggle of [null,0,1,"false","true"]) await request(path,{ id,toggle },400);
  for (const invalid of ["post_legacy",relay.ref.id,"pub_bad",1]) await request(path,{ id:invalid,toggle:true },400);
  await request("engagement",{ target:id },404);
  relay.paused = true;
  await call(true,403);
  relay.paused = false;
  relay.allowed = false;
  await call(true,404);
  relay.allowed = true;
  assert.deepEqual(await call(),empty);
  assert.deepEqual(await call(true),liked);
  source.revokePublication(author,relay.ref);
  await call(false,404);
  await call(true,404);
  source.publication(author,{ metadata:{ action:"delete",id:relay.ref.id },files:[] });
  const next = publish();
  assert.notEqual(next,id);
  assert.deepEqual(await request(path,{ id:next,toggle:false }),empty);
  await call(false,404);
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("验票期间换票或撤稿，旧请求不能写入",async t => {
  const { call,relay,login,source,author } = await fixture(t);
  relay.at = relay.checks + 1;
  relay.change = login;
  await call(true,401);
  assert.deepEqual(await call(),empty);
  relay.at = relay.checks + 1;
  relay.change = () => source.revokePublication(author,relay.ref);
  await call(true,404);
});

test("图文点赞查询共用读限额，切换共用内容写入限额，拒绝时不翻转",async t => {
  const now = Date.now();
  t.mock.method(Date,"now",() => now);
  const { call,id,request,as,viewer } = await fixture(t);
  for (let n=0;n<119;n++) await call();
  await call(false,429);
  await request("publication-detail",{ id },429);
  for (let n=0;n<20;n++) await call(true);
  await call(true,429);
  await request("publication-reply",{ id,parent:"",replyTo:"",body:"测试" },429);
  assert.deepEqual(as(viewer),empty);
});
