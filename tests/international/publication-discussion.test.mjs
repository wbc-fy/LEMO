import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { publicationReadFixture } from "./publication-read.test.mjs";

const list = "publication-discussion";
const reply = "publication-reply";
const engagement = "publication-engagement";
const reaction = "publication-reaction";
const remove = "publication-remove";
const report = "publication-report";
const actions = (id,comment) => [
  [engagement,{ id,comment }], [reaction,{ id,comment,emoji:"" }],
  [report,{ id,comment,body:"举报内容" }], [remove,{ id,comment }],
];
const page = id => ({ id,page:1,perPage:50 });
const message = id => ({ id,body:"国际图文评论",parent:"",replyTo:"" });
const empty = { items:[],totalItems:0 };
const member = { subject:"m".repeat(32),eligible:true,paused:false };

async function fixture(t) {
  const f = await publicationReadFixture(t,true,undefined,true);
  const id = f.publish();
  const { source,authority,viewer,author } = f;
  source.register(member.subject);
  const admin = { ...author,admin:true };
  const active = { ...authority,author:subject => [author,viewer,member].find(v => v.subject === subject) };
  const moderate = (target, action="publish") => source.moderatePublicationComment(admin,{ id,target,action },active);
  const send = (actor, changes={}) => source.publicationDiscussion(actor,{ ...message(id),...changes },authority,true).id;
  const block = (actor,peer,blocked=true) => source.write("/v1/block",actor,{ subject:peer.subject,blocked });
  return { ...f,id,admin,moderate,send,block };
}

test("读取授权与讨论开关缺一不可",async t => {
  for (const [enabled,option] of [[true,undefined],[true,false],[true,"true"],[false,true]]) {
    const f = await publicationReadFixture(t,enabled,undefined,option);
    assert.equal(Object.hasOwn(f.session,"publicationDiscussion"),false);
    assert.equal(Object.hasOwn(f.session,"publicationInteractions"),false);
    const id = f.publish();
    await f.request(list,page(id),404);
    await f.request(reply,message(id),404);
    for (const [path,data] of actions(id,1)) await f.request(path,data,404);
  }
});

test("同源验票，评论待审仅本人和管理可见，审核后才能回复，主楼下架级联",async t => {
  const { request,session,id,source,author,authority,viewer,admin,moderate,relay } = await fixture(t);
  assert.equal(session.publicationDiscussion,true);
  assert.equal(session.publicationInteractions,true);
  assert.equal(session.publicationRead,true);
  const { id:target } = await request(reply,message(id));
  assert.ok(Number.isSafeInteger(target) && target > 0);
  const { items:[row],totalItems } = await request(list,page(id));
  assert.equal(totalItems,1);
  assert.deepEqual(row,{ id:target,created:row.created,author:viewer.subject,body:message(id).body,
    parent:"",replyTo:"",status:"pending" });
  assert.deepEqual(source.publicationDiscussion(author,page(id),authority),empty);
  assert.equal(source.publicationDiscussion(admin,page(id),authority).totalItems,1);
  assert.throws(() => source.moderatePublicationComment(admin,{ id,target,action:"publish" },authority));
  const child = { ...message(id),parent:String(target),replyTo:viewer.subject };
  await request(reply,child,404);
  moderate(target);
  await request(reply,{ ...child,replyTo:author.subject },404);
  const sub = await request(reply,child);
  moderate(sub.id);
  await request(reply,{ ...child,parent:String(sub.id) },404);
  const result = await request(list,{ ...page(id),perPage:1 });
  assert.equal(result.totalItems,2);
  assert.equal(result.items[0].parent,String(target));
  assert.equal(result.items[0].replyTo,viewer.subject);
  moderate(target,"hide");
  assert.deepEqual(await request(list,page(id)),empty);
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("按条目反查、治理、举报、互动及旧待审列表不能接触本地评论",async t => {
  const { request,id,moderate,relay,admin,source,send } = await fixture(t);
  const target = send(member);
  const ref = { kind:"comment",target };
  relay.admin = true;
  assert.deepEqual(source.feed(admin).pendingComments,[]);
  await request("moderate",{ ...ref,action:"publish" },404);
  await request("moderate",{ ...ref,action:"hide" },404);
  moderate(target);
  await request("reactions",{ ...ref,emoji:"" },404);
  await request("engagement",{ target:id,comment:target },404);
  await request("report",{ ...ref,body:"禁止转发" },404);
  await request("remove",ref,404);
  await request("moderate",{ ...ref,action:"hide" },404);
  for (const kind of ["post","kit","mod_part","owned"]) {
    await request("discussion",{ kind,target:id,page:1,perPage:10 },404);
    await request("reply",{ kind,target:id,parent:"",replyTo:"",body:"旧接口" },404);
  }
  await request("reply",{ kind:"kit",target:"kit",parent:"old_"+id,replyTo:"",body:"楼层" },404);
  assert.equal((await request(list,page(id))).totalItems,1);
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("先按双向屏蔽过滤整楼和回复对象，再统计分页，屏蔽阻断互动",async t => {
  const { request,id,author,viewer,send,moderate,block } = await fixture(t);
  const first = send(author);
  moderate(first);
  const second = send(member);
  moderate(second);
  const parent = String(second);
  moderate(send(author,{ parent,replyTo:member.subject }));
  moderate(send(member,{ parent:String(first),replyTo:author.subject }));
  moderate(send(author,{ parent:String(first),replyTo:member.subject }));
  assert.equal((await request(list,page(id))).totalItems,5);
  for (const [a,b] of [[viewer,member],[member,viewer]]) {
    block(a,b);
    const one = await request(list,{ ...page(id),perPage:1 });
    assert.equal(one.totalItems,1);
    assert.equal(one.items[0].id,first);
    await request(reply,{ ...message(id),parent },404);
    await request(reply,{ ...message(id),parent:String(first),replyTo:member.subject },404);
    block(a,b,false);
  }
  block(author,viewer);
  await request(list,page(id),404);
  await request(reply,message(id),404);
});

test("撤权、暂停、换票与错误参数不能读写，拒绝其他图文的楼层",async t => {
  const { request,id,author,relay,login,session,source,send,moderate,publish } = await fixture(t);
  for (const bad of [{ page:0 },{ perPage:0 },{ perPage:51 },{ perPage:1.5 },{ admin:true },{ id:"intl_post_private" }])
    await request(list,{ ...page(id),...bad },400);
  for (const bad of [{ parent:"old_1" },{ parent:1 },{ parent:"01" },{ parent:null },{ replyTo:author.subject },
    { body:" " },{ body:"x".repeat(501) },{ kind:"post" },{ id:1 }]) await request(reply,{ ...message(id),...bad },400);
  const root = send(author);
  moderate(root);
  source.revokePublication(author,relay.ref);
  await request(reply,message(id),404);
  await request(list,page(id),404);
  source.publication(author,{ metadata:{ action:"delete",id:relay.ref.id },files:[] });
  const next = publish();
  assert.notEqual(next,id);
  await request(reply,{ ...message(next),parent:String(root) },404);
  relay.paused = true;
  await request(reply,message(next),403);
  relay.paused = false;
  await login();
  await request(reply,message(next),401,{ "X-Lemo-Revision":session.revision });
  relay.at = relay.checks+1;
  relay.change = () => login();
  await request(reply,message(next),401);
  assert.deepEqual(await request(list,page(next)),empty);
  relay.allowed = false;
  await request(list,page(next),404);
  await request(reply,message(next),404);
});

test("新讨论同源、方法、体积与身份限制在写入前生效",async t => {
  const { request,id } = await fixture(t);
  for (const [path,data] of [[reply,message(id)],[list,page(id)]]) {
    await request(path,data,403,{ Origin:"http://127.0.0.1:12001" });
    await request(path,data,405,{},"GET");
    await request(path,data,401,{ "X-Lemo-Subject":member.subject });
    await request(path,{ ...data,body:"x".repeat(16384) },413);
  }
  assert.deepEqual(await request(list,page(id)),empty);
});

test("审核前点名的楼中楼作者已不可见时不能再放行",async t => {
  const { id,send,author,moderate,request } = await fixture(t);
  const root = send(author);
  moderate(root);
  const parent = String(root);
  const child = send(member,{ parent });
  moderate(child);
  const pending = await request(reply,{ ...message(id),parent,replyTo:member.subject });
  moderate(child,"hide");
  assert.throws(() => moderate(pending.id));
});

test("点赞和表情独立切换，聚合仅返回计数和本人的选择",async t => {
  const { id,request,source,authority,send,author,moderate,relay,block,viewer } = await fixture(t);
  const comment = send(author);
  const ref = { id,comment };
  for (const [path,data] of actions(id,comment)) await request(path,data,404);
  moderate(comment);
  assert.deepEqual(await request(engagement,ref),{ items:{} });
  await request(reaction,{ ...ref,emoji:"?" },400);
  for (const emoji of ["","👍","❤️"]) {
    assert.deepEqual(await request(reaction,{ ...ref,emoji }),{ active:true });
    source.publicationInteraction(member,"/v1/"+reaction,{ ...ref,emoji },authority);
  }
  assert.deepEqual(await request(reaction,{ ...ref,emoji:"❤️" }),{ active:false });
  const expected = { items:{ [comment]:{ likes:2,liked:true,reactions:{ "👍":2,"❤️":1 },mine:{ "👍":true } } } };
  assert.deepEqual(await request(engagement,ref),expected);
  assert.deepEqual(await request(engagement,{ id,comment:null }),expected);
  block(member,viewer);
  assert.deepEqual((await request(engagement,ref)).items[comment],{
    likes:1,liked:true,reactions:{ "👍":1 },mine:{ "👍":true },
  });
  assert.deepEqual(await request(reaction,{ ...ref,emoji:"" }),{ active:false });
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("本人可撤下待审与已发布主楼，子楼互动随主楼一起隐藏",async t => {
  const { id,request,send,viewer,moderate } = await fixture(t);
  const pending = send(viewer);
  assert.deepEqual(await request(remove,{ id,comment:pending }),{ ok:true });
  assert.throws(() => moderate(pending));
  const root = send(viewer);
  moderate(root);
  await request(report,{ id,comment:root,body:"本人" },404);
  const child = send(member,{ parent:String(root) });
  moderate(child);
  await request(reaction,{ id,comment:child,emoji:"" });
  await request(remove,{ id,comment:child },404);
  await request(remove,{ id,comment:root });
  await request(remove,{ id,comment:root },404);
  assert.deepEqual(await request(engagement,{ id,comment:null }),{ items:{} });
  for (const [path,data] of actions(id,child)) await request(path,data,404);
  assert.deepEqual(await request(list,page(id)),empty);
});

test("举报去重、管理员按图文处置，旧治理入口不能读取或结案",async t => {
  const { id,source,authority,admin,request,send,viewer,moderate,relay } = await fixture(t);
  const comment = send(member);
  moderate(comment);
  const data = { id,comment,body:"请核查" };
  for (const body of [" ","字".repeat(301)]) await request(report,{ ...data,body },400);
  assert.deepEqual(await request(report,data),{ ok:true });
  await request(report,{ ...data,body:"重复举报" });
  const read = () => source.publicationReports(admin,{ id },authority).items;
  assert.throws(() => source.publicationReports(viewer,{ id },authority));
  const rows = read();
  assert.equal(rows.length,1);
  const [{ id:target,created }] = rows;
  assert.deepEqual({ ...rows[0] },{ id:target,created,target:comment,body:data.body,status:"published",excerpt:message(id).body });
  assert.deepEqual(source.feed(admin).reports,[]);
  assert.deepEqual(source.reports(viewer.subject).items,[]);
  relay.admin = true;
  await request("moderate",{ kind:"report",target,action:"resolve" },404);
  assert.throws(() => source.moderatePublicationComment(viewer,{ id,target,action:"resolve" },authority));
  moderate(comment,"hide");
  assert.equal(read()[0].status,"hidden");
  moderate(target,"resolve");
  assert.deepEqual(read(),[]);
  assert.throws(() => moderate(target,"resolve"));
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});

test("屏蔽任一关联作者时不可单查、计数或写互动",async t => {
  const { id,request,author,viewer,send,moderate,block } = await fixture(t);
  const root = send(author);
  moderate(root);
  const child = send(member,{ parent:String(root) });
  moderate(child);
  const named = send(author,{ parent:String(root),replyTo:member.subject });
  moderate(named);
  for (const comment of [child,named]) await request(reaction,{ id,comment,emoji:"" });
  for (const [a,b] of [[member,viewer],[viewer,member]]) {
    block(a,b);
    for (const comment of [child,named]) {
      for (const [path,data] of actions(id,comment)) await request(path,data,404);
    }
    assert.deepEqual(await request(engagement,{ id,comment:null }),{ items:{} });
    block(a,b,false);
  }
  const other = send(member);
  moderate(other);
  const sub = send(author,{ parent:String(other) });
  moderate(sub);
  block(member,viewer);
  for (const [path,data] of actions(id,sub)) await request(path,data,404);
});

test("所有互动严格绑定来源、字段、版本、当前授权与稿件",async t => {
  const { id,request,send,moderate,relay,session,login } = await fixture(t);
  const comment = send(member);
  moderate(comment);
  const batch = actions(id,comment);
  await login();
  for (const [path,data] of batch) {
    await request(path,data,403,{ Origin:"http://127.0.0.1:12001" });
    await request(path,data,401,{ "X-Lemo-Revision":session.revision });
    await request(path,{ ...data,subject:member.subject },400);
    for (const invalid of [0,-1,1.5,"1",Number.MAX_SAFE_INTEGER+1]) await request(path,{ ...data,comment:invalid },400);
    if (path !== engagement) await request(path,{ ...data,comment:null },400);
    relay.paused = true;
    await request(path,data,403);
    relay.paused = false;
  }
});

test("撤权与同号重投后旧评论号无法被新稿件使用",async t => {
  const { id,request,send,moderate,relay,author,source,publish,admin,authority } = await fixture(t);
  const comment = send(member);
  moderate(comment);
  await request(report,{ id,comment,body:"只属于旧稿" });
  const [{ id:target }] = source.publicationReports(admin,{ id },authority).items;
  source.revokePublication(author,relay.ref);
  assert.throws(() => source.publicationReports(admin,{ id },authority));
  for (const [path,data] of actions(id,comment)) await request(path,data,404);
  source.publication(author,{ metadata:{ action:"delete",id:relay.ref.id },files:[] });
  const next = publish();
  for (const [path,data] of actions(next,comment)) await request(path,data,404);
  assert.deepEqual(source.publicationReports(admin,{ id:next },authority).items,[]);
  assert.throws(() => source.moderatePublicationComment(admin,{ id:next,target,action:"resolve" },authority));
});

test("最近千条只统计可见评论，指定公开旧楼仍可单查",async t => {
  const { database,id,author,viewer,request,block } = await fixture(t);
  const db = new DatabaseSync(database);
  try {
    db.prepare(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<1002)
      INSERT INTO entries(id,kind,author,created,body,status,target_kind,target_id)
      SELECT i,'comment',CASE WHEN i=1002 THEN ? ELSE ? END,i,'内容','published','post',? FROM seq`)
      .run(member.subject,author.subject,"@"+id);
  } finally { db.close(); }
  for (const comment of [1,2,3,1002]) await request(reaction,{ id,comment,emoji:"" });
  const keys = async () => Object.keys((await request(engagement,{ id,comment:null })).items);
  assert.deepEqual(await keys(),["3","1002"]);
  block(viewer,member);
  assert.deepEqual(await keys(),["2","3"]);
  assert.equal((await request(engagement,{ id,comment:1 })).items[1].liked,true);
});

test("图文回复消耗内容写入额度，读取独立限流",async t => {
  const now = Date.now();
  t.mock.method(Date,"now",() => now);
  const { request,id } = await fixture(t);
  const { id:comment } = await request(reply,message(id));
  for (let i=1;i<20;i++) await request(reply,message(id));
  await request(reply,message(id),429);
  for (const [path,data] of actions(id,comment).slice(1)) await request(path,data,429);
  assert.deepEqual(await request(engagement,{ id,comment:null }),{ items:{} });
  assert.equal((await request(list,page(id))).totalItems,20);
});
