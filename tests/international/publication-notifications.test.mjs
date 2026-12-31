import assert from "node:assert/strict";
import { test } from "node:test";
import { communityStore } from "../../international/archive/store.mjs";
import { publicationReadFixture } from "./publication-read.test.mjs";

const path = "publication-notifications";
const page = { before:0,event:0,through:0 };

test("国际通知沿用图文讨论开关",async t => {
  const f = await publicationReadFixture(t);
  assert.equal(f.session.publicationNotifications,undefined);
  await f.request(path,page,404);
});

test("仅通知收件人，双账号游标独立，点击和标记都重查屏蔽、撤权、身份",async t => {
  const people = new Map();
  const authority = {
    author:subject => people.get(subject),
    review:binding => ({ ...binding,trusted:true }),
    publication:binding => ({ ...binding,allowed:true }),
  };
  const { publish,request,viewer,author,source,relay,login,database } = await publicationReadFixture(t,true,authority,true);
  for (const person of [viewer,author]) people.set(person.subject,person);
  assert.equal((await request("session",{})).publicationNotifications,true);
  const id = publish();
  const send = (actor,parent="",replyTo="") => source.publicationDiscussion(actor,
    { id,body:"不复制正文",parent,replyTo },authority,true).id;
  const approve = (target,action="publish") =>
    source.moderatePublicationComment({ ...author,admin:true },{ id,target,action },authority);
  const mine = (args={}) => source.publicationNotifications(author,{ ...page,...args },authority);
  const read = (args={},status=200,headers) => request(path,{ ...page,...args },status,headers);
  approve(send(author));
  const root = send(viewer);
  assert.equal(mine().unread,0);
  approve(root);
  const first = mine().items[0];
  assert.equal(first.post,id);
  assert.equal(first.reply,false);
  assert.equal((await read()).unread,0);
  await read({ through:first.event },404);
  const child = send(author,String(root),viewer.subject);
  approve(child);
  const result = await read();
  assert.equal(result.unread,1);
  const { event } = result.items[0];
  assert.deepEqual(result.items,[{ event,created:result.items[0].created,post:id,title:"模型",reply:true }]);
  assert.deepEqual(await read({ through:event }),{ read:event });
  assert.equal((await read()).unread,0);
  assert.equal(mine().unread,1);
  const reopened = communityStore(database);
  try {
    assert.equal(reopened.publicationNotifications(viewer,page,authority).read,event);
    assert.equal(reopened.publicationNotifications(author,page,authority).read,0);
  } finally {
    reopened.close();
  }
  assert.equal(mine({ through:first.event }).read,first.event);
  const late = send(author,String(root));
  approve(send(author,String(root)));
  const next = (await read()).items[0].event;
  approve(late);
  await read({ through:next });
  assert.equal((await read({ through:event })).read,next);
  assert.equal((await read()).unread,1);
  assert.equal((await read({ before:next })).items[0].event,event);
  await read({ event,through:event },400);
  await read({ through:99999 },404);
  await read({},401,{ "X-Lemo-Subject":author.subject });
  const old = await login();
  await login();
  await read({},401,{ "X-Lemo-Revision":old.revision });
  for (const actor of [viewer,author]) {
    const subject = actor === viewer ? author.subject : viewer.subject;
    source.write("/v1/block",actor,{ subject,blocked:true });
    assert.deepEqual((await read()).items,[]);
    assert.equal(mine().unread,0);
    assert.deepEqual((await read({ event })).items,[]);
    await read({ through:event },404);
    source.write("/v1/block",actor,{ subject,blocked:false });
  }
  people.delete(viewer.subject);
  assert.deepEqual(mine().items,[]);
  people.set(viewer.subject,viewer);
  approve(child,"hide");
  assert.deepEqual((await read({ event })).items,[]);
  source.revokePublication(author,relay.ref);
  assert.deepEqual((await read()).items,[]);
  assert.equal((await read()).unread,0);
  assert.deepEqual(mine().items,[]);
  for (const body of relay.requests) assert.deepEqual(Object.keys(body),[body.code ? "code" : "token"]);
});
