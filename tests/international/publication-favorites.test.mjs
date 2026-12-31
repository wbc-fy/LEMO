import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { communityStore } from "../../international/archive/store.mjs";
import { publicationReadFixture } from "./publication-read.test.mjs";

const favorite = "publication-favorite";
const list = "publication-favorites";
const flag = "publication-flag";
const first = { page:1,perPage:10 };
const empty = { ...first,items:[],totalItems:0,totalPages:0 };
const off = { favorited:false,favorites:0 };
const on = { favorited:true,favorites:1 };
const other = { subject:"b".repeat(32),eligible:true,paused:false };
const actions = id => [
  [favorite,{ id,toggle:false }], [favorite,{ id,toggle:true }], [list,first], [flag,{ id,body:"测试" }],
];

async function fixture(t) {
  const f = await publicationReadFixture(t,true,undefined,true);
  assert.equal(f.session.publicationFavorites,true);
  assert.equal(f.session.publicationReports,true);
  const id = f.publish();
  f.source.register(other.subject);
  const admin = { ...other,admin:true };
  const call = (actor,path,data,store=f.source) => store.publicationInteraction(actor,"/v1/"+path,data,f.authority);
  const save = (key=id,toggle=true) => f.request(favorite,{ id:key,toggle });
  const page = (page=1,perPage=10) => f.request(list,{ page,perPage });
  const flags = (actor=admin,key=id) => f.source.publicationFlags(actor,{ id:key },f.authority).items;
  const resolve = (target,actor=admin,key=id) => f.source.resolvePublicationFlag(actor,{ id:key,target },f.authority);
  const block = (a,b,blocked=true) => f.source.write("/v1/block",a,{ subject:b.subject,blocked });
  return { ...f,id,admin,call,save,page,flags,resolve,block };
}

test("收藏与帖子举报要求图文权限源和讨论能力，旧会话不声明新能力",async t => {
  for (const [enabled,discussion] of [[false,true],[true,undefined],[true,"true"]]) {
    const f = await publicationReadFixture(t,enabled,undefined,discussion);
    assert.equal(Object.hasOwn(f.session,"publicationFavorites"),false);
    assert.equal(Object.hasOwn(f.session,"publicationReports"),false);
    for (const [path,data] of actions(f.publish())) await f.request(path,data,404);
  }
});

test("收藏只列本人，最近收藏优先，按授权后总数分页，支持取消与重开库",async t => {
  const { id,publish,page,save,call,request,viewer,database,source,author,relay } = await fixture(t);
  const next = publish(undefined,true,"intl_post_next");
  const last = publish(undefined,true,"intl_post_last");
  const lastRef = relay.ref;
  assert.deepEqual(await page(),empty);
  assert.deepEqual(await save(id,false),off);
  assert.deepEqual(await save(),on);
  assert.deepEqual(await save(next),on);
  assert.deepEqual(await save(last),on);
  assert.deepEqual(await request("publication-like",{ id,toggle:false }),{ liked:false,likes:0 });
  assert.deepEqual(call(other,list,first),empty);
  assert.deepEqual(call(other,favorite,{ id,toggle:false }),{ favorited:false,favorites:1 });
  assert.deepEqual(call(other,favorite,{ id,toggle:true }),{ favorited:true,favorites:2 });
  const card = async id => (await request("publication-detail",{ id })).item;
  const oldCard = await card(id), nextCard = await card(next), lastCard = await card(last);
  assert.deepEqual(await page(1,2),{ items:[lastCard,nextCard],page:1,perPage:2,totalItems:3,totalPages:2 });
  assert.deepEqual(await page(2,2),{ items:[oldCard],page:2,perPage:2,totalItems:3,totalPages:2 });
  assert.deepEqual((await page(3,2)).items,[]);
  assert.deepEqual(await save(),{ favorited:false,favorites:1 });
  assert.deepEqual(await save(),{ favorited:true,favorites:2 });
  const reopened = communityStore(database);
  try {
    assert.deepEqual(call(viewer,list,first,reopened).items,[oldCard,lastCard,nextCard]);
    assert.deepEqual(call(other,list,first,reopened).items,[oldCard]);
  } finally { reopened.close(); }
  source.revokePublication(author,lastRef);
  assert.deepEqual(await page(1,2),{ items:[oldCard,nextCard],page:1,perPage:2,totalItems:2,totalPages:1 });
  await request(favorite,{ id:last,toggle:true },404);
  relay.allowed = false;
  assert.deepEqual(await page(),empty);
  relay.allowed = true;
  await save(id);
  await save(next);
  assert.deepEqual(await page(),empty);
  assert.deepEqual(call(other,list,first).items,[oldCard]);
});

test("双向屏蔽时隐藏收藏记录和计数，不能修改、举报或通过管理接口绕过",async t => {
  const { id,request,save,page,block,viewer,author,call,flags,admin } = await fixture(t);
  await save();
  call(other,favorite,{ id,toggle:true });
  for (const [a,b] of [[viewer,other],[other,viewer]]) {
    block(a,b);
    assert.deepEqual(await save(id,false),on);
    block(a,b,false);
  }
  for (const [a,b] of [[viewer,author],[author,viewer]]) {
    block(a,b);
    assert.deepEqual(await page(),empty);
    for (const [path,data] of actions(id)) if (path !== list) await request(path,data,404);
    block(a,b,false);
    assert.deepEqual(await save(id,false),{ favorited:true,favorites:2 });
  }
  block(author,admin);
  assert.throws(() => flags());
  assert.deepEqual(await save(id,false),on);
});

test("帖子举报保留首份、分人去重、隐藏名单，仅管理员可按原公开号结案并留审计",async t => {
  const { request,call,source,author,viewer,admin,id,publish,flags,resolve,database,relay,authority } = await fixture(t);
  const second = publish(undefined,true,"intl_post_second");
  const report = body => request(flag,{ id,body });
  for (const body of [""," ","字".repeat(301),null,1,"坏\u0000字符"]) await request(flag,{ id,body },400);
  assert.throws(() => call(author,flag,{ id,body:"本人" }));
  assert.equal((await request("publication-detail",{ id })).canReport,true);
  assert.equal(source.publicationDetail(author,id,authority,true).canReport,false);
  assert.deepEqual(await report("  一  "),{ ok:true,created:true });
  assert.deepEqual(await report("重复"),{ ok:true,created:false });
  const long = "字".repeat(300);
  call(other,flag,{ id,body:long });
  assert.throws(() => flags(viewer));
  const rows = flags();
  assert.equal(rows.length,2);
  const [{ id:target,created }] = rows;
  assert.deepEqual({ ...rows[0] },{ id:target,created,body:"一" });
  assert.equal(rows[1].body,long);
  assert.deepEqual(source.feed(admin).reports,[]);
  assert.deepEqual(source.reports(viewer.subject).items,[]);
  await request("moderate",{ kind:"report",target,action:"resolve" },403);
  assert.throws(() => source.moderatePublicationComment(admin,{ id,target,action:"resolve" },authority));
  assert.throws(() => resolve(target,viewer));
  assert.throws(() => resolve(target,admin,second));
  relay.allowed = false;
  assert.throws(() => flags());
  assert.throws(() => resolve(target));
  relay.allowed = true;
  assert.deepEqual(resolve(target),{ ok:true });
  assert.throws(() => resolve(target));
  assert.deepEqual(await report("结案后重复"),{ ok:true,created:false });
  assert.deepEqual(flags(),[rows[1]]);
  const db = new DatabaseSync(database,{ readOnly:true });
  try {
    const audit = db.prepare("SELECT actor,target FROM decisions WHERE kind='publication_flag' AND action='resolve'").all();
    assert.deepEqual(audit.map(row => ({ ...row })),[{ actor:admin.subject,target }]);
  } finally { db.close(); }
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("撤稿重投不继承收藏、举报和结案权限",async t => {
  const { id,save,page,request,flags,resolve,source,author,relay,publish,admin } = await fixture(t);
  await save();
  await request(flag,{ id,body:"原件" });
  const [{ id:target }] = flags();
  source.revokePublication(author,relay.ref);
  assert.deepEqual(await page(),empty);
  assert.throws(() => flags());
  assert.throws(() => resolve(target));
  await request(flag,{ id,body:"已撤稿" },404);
  source.publication(author,{ metadata:{ action:"delete",id:relay.ref.id },files:[] });
  const next = publish();
  assert.deepEqual(await save(next,false),off);
  assert.deepEqual(flags(admin,next),[]);
  await request(flag,{ id:next,body:"新稿" });
  assert.throws(() => resolve(target,admin,next));
  assert.equal(flags(admin,next).length,1);
});

test("收藏和举报拒绝跨站、冒名、旧会话、暂停及换票期间请求",async t => {
  const { id,login,session,request,relay,page,flags } = await fixture(t);
  await login();
  for (const [path,data] of actions(id)) {
    await request(path,data,403,{ Origin:"http://127.0.0.1:12001" });
    await request(path,data,401,{ "X-Lemo-Subject":other.subject });
    await request(path,data,401,{ "X-Lemo-Revision":session.revision });
    await request(path,{ ...data,subject:other.subject },400);
    relay.paused = true;
    await request(path,data,403);
    relay.paused = false;
    relay.at = relay.checks + 1;
    relay.change = login;
    await request(path,data,401);
  }
  assert.deepEqual(await page(),empty);
  assert.deepEqual(flags(),[]);
});

test("列表严格限制分页，不能对旧帖、私稿或错误参数执行收藏与举报",async t => {
  const { id,request,flags,page,relay } = await fixture(t);
  for (const invalid of [{ page:0 },{ page:1.5 },{ page:1000001 },{ perPage:0 },{ perPage:51 },{ perPage:"1" }])
    await request(list,{ ...first,...invalid },400);
  await request(favorite,{ id },400);
  for (const toggle of [1,0,"true",null]) await request(favorite,{ id,toggle },400);
  for (const invalid of ["legacy",relay.ref.id,"pub_bad",1]) {
    await request(favorite,{ id:invalid,toggle:true },400);
    await request(flag,{ id:invalid,body:"错误目标" },400);
  }
  assert.deepEqual(await page(),empty);
  assert.deepEqual(flags(),[]);
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("收藏查询和列表用读额度，切换与举报用写额度，限流时不改变状态",async t => {
  const now = Date.now();
  t.mock.method(Date,"now",() => now);
  const { id,request,save,page,call,viewer,flags } = await fixture(t);
  await page();
  for (let n=0;n<118;n++) await save(id,false);
  await request(list,first,429);
  await request(favorite,{ id,toggle:false },429);
  await request(flag,{ id,body:"保留" });
  for (let n=0;n<19;n++) await save();
  await request(favorite,{ id,toggle:true },429);
  await request(flag,{ id,body:"限流" },429);
  assert.deepEqual(call(viewer,favorite,{ id,toggle:false }),on);
  assert.equal(flags()[0].body,"保留");
});
