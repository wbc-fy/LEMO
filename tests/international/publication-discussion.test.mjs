import assert from "node:assert/strict";
import { test } from "node:test";
import { publicationReadFixture } from "./publication-read.test.mjs";

const list = "publication-discussion";
const reply = "publication-reply";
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
    const id = f.publish();
    await f.request(list,page(id),404);
    await f.request(reply,message(id),404);
  }
});

test("同源验票，评论待审仅本人和管理可见，审核后才能回复，主楼下架级联",async t => {
  const { request,session,id,source,author,authority,viewer,admin,moderate,relay } = await fixture(t);
  assert.equal(session.publicationDiscussion,true);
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

test("图文回复消耗内容写入额度，读取独立限流",async t => {
  const now = Date.now();
  t.mock.method(Date,"now",() => now);
  const { request,id } = await fixture(t);
  for (let i=0;i<20;i++) await request(reply,message(id));
  await request(reply,message(id),429);
  assert.equal((await request(list,page(id))).totalItems,20);
});
