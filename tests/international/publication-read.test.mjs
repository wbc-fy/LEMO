import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { createCommunityServer } from "../../international/archive/server.mjs";
import { communityStore } from "../../international/archive/store.mjs";

const origin = "http://127.0.0.1:12001", communityOrigin = "http://localhost:12002";
const author = { subject: "a".repeat(32), eligible: true, paused: false };
const viewer = { subject: "v".repeat(32), eligible: true, paused: false };
const privateId = "intl_post_private";
const query = { kind: "kit", kitIds: ["kit1","kit2"], tutorial: true, page: 1, perPage: 5 };
const post = { title: "模型", excerpt: "公开文字", board: "广场", tags: ["教程"], kitId: "kit1", siteTags: ["私有"] };
const rights = { version: 1, origin: "adapt", source: "原作者授权文件", agree: true, grant: "view" };

async function listen(server) {
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  return "http://127.0.0.1:" + server.address().port;
}
function close(server) {
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

export { fixture as publicationReadFixture };
async function fixture(t, enabled = true, injected, publicationDiscussion) {
  const dir = await mkdtemp(join(tmpdir(),"lemo-read-"));
  const database = join(dir,"community.sqlite");
  const source = communityStore(database);
  source.register(author.subject);
  const secret = randomBytes(32).toString("hex");
  const tokens = new Set();
  const relay = { checks: 0, paused: false, allowed: true, valid: true, requests: [] };
  const bridge = createServer(async (req,res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    relay.requests.push(body);
    if (req.headers["x-lemo-bridge"] !== secret || req.headers.cookie || req.headers.authorization)
      return res.writeHead(403).end();
    if (req.url === "/api/lemo/international/exchange" && body.code) {
      const token = randomBytes(24).toString("hex");
      tokens.add(token);
      return res.end(JSON.stringify({ subject: viewer.subject, admin: false, token }));
    }
    if (req.url === "/api/lemo/international/check" && tokens.has(body.token)) {
      if (++relay.checks === relay.at) await relay.change();
      if (relay.valid) return res.end(JSON.stringify({ subject: viewer.subject, admin: relay.admin ?? false, paused: relay.paused }));
    }
    return res.writeHead(401).end();
  });
  const issuer = await listen(bridge);
  const authority = injected ?? {
    author: subject => subject === author.subject ? author : null,
    review: binding => ({ ...binding, trusted: true }),
    publication: binding => ({ ...binding, allowed: relay.allowed }),
  };
  const service = createCommunityServer({ origin, communityOrigin, database, issuer, secret, publicationDiscussion,
    ...(enabled ? { publicationAuthority: authority } : {}) });
  t.after(async () => {
    await close(service);
    await close(bridge);
    source.close();
    await rm(dir,{ recursive: true, force: true });
  });
  const base = await listen(service);
  let cookie, session;
  async function request(path, data, expected = 200, headers = {}, method = "POST") {
    const res = await fetch(base + "/v1/" + path, {
      method, body: method === "POST" ? JSON.stringify(data) : undefined,
      headers: { "Content-Type": "application/json", Origin: communityOrigin, Cookie: cookie,
        ...(path === "session" ? {} : { "X-Lemo-Subject": viewer.subject, "X-Lemo-Revision": session.revision }),
        ...headers },
    });
    const json = await res.json();
    assert.equal(res.status,expected,json.message);
    assert.equal(res.headers.get("cache-control"),"no-store");
    assert.equal(res.headers.get("access-control-allow-origin"),null);
    if (expected >= 400) assert.deepEqual(Object.keys(json),["message"]);
    return json;
  }
  async function login() {
    const res = await fetch(base + "/sso", {
      method: "POST", headers: { Origin: origin }, redirect: "manual",
      body: new URLSearchParams({ code: randomBytes(24).toString("hex") }),
    });
    assert.equal(res.status,303);
    cookie = res.headers.get("set-cookie").split(";")[0];
    await res.text();
    session = await request("session",{});
    return session;
  }
  await login();
  function publish(bytes, grant = true, key = privateId) {
    const files = bytes ? [{ mime: "image/png", bytes }] : [];
    source.publication(author, { files, metadata: { action: "submit", post, rights,
      id: key, coverIndex: bytes ? 0 : null } });
    const { ticket, nonce } = source.publicationReview(author,{ action:"claim" });
    if (bytes) source.publicationReview(author,{ action:"image", ticket, nonce, index:0 });
    source.publicationReview(author,{ action:"finish", ticket, nonce, error:false,
      results:bytes ? ["none","none"] : ["none"] });
    relay.ref = { id:key,ticket };
    if (grant) return source.authorizePublication(author,relay.ref,authority).id;
  }
  return { source, relay, request, publish, login, session, database, author, query, authority, viewer };
}

test("旧讨论接口在向签发端发送国际帖子编号前拒绝请求", async t => {
  const { request, relay } = await fixture(t);
  const before = relay.requests.length;
  for (const target of [privateId, "pub_" + "e".repeat(32), "pub_bad"]) {
    const ref = { kind:"post", target };
    await request("discussion",{ ...ref, page:1, perPage:10 },404);
    await request("reply",{ ...ref, body:"测试", parent:null, replyTo:null },404);
    await request("engagement",ref,404);
  }
  assert.equal(relay.requests.length,before);
});

const png = () => sharp({ create:{ width:1024,height:512,channels:3,background:"blue" } })
  .withMetadata().png().toBuffer();

test("默认启动没有图文读取能力，即使已有展示授权也拒绝三个入口", async t => {
  const f = await fixture(t,false);
  assert.equal(Object.hasOwn(f.session,"publicationRead"),false);
  const id = f.publish();
  await f.request("publication-query",{ query },404);
  await f.request("publication-detail",{ id },404);
  await f.request("publication-image",{ id,slot:0 },404);
});

test("只读授权文字和去除元数据的缩略图，签发端只见票据", async t => {
  const f = await fixture(t);
  assert.equal(f.session.publicationRead,true);
  const original = await png();
  const id = f.publish(original);
  const page = await f.request("publication-query",{ query });
  assert.equal(page.items.length,1);
  const item = { id, title:post.title, excerpt:post.excerpt, tags:post.tags, kitId:post.kitId,
    status:"published", publishedAt:page.items[0].publishedAt };
  assert.ok(Number.isSafeInteger(item.publishedAt));
  assert.deepEqual(page,{ items:[item],totalItems:1,page:1,perPage:5 });
  assert.deepEqual(await f.request("publication-detail",{ id }),{ item,images:1,coverIndex:0,canReport:false });
  const image = await f.request("publication-image",{ id,slot:0 });
  assert.deepEqual(Object.keys(image).sort(),["id","jpeg","slot"]);
  assert.equal(image.id,id);
  assert.equal(image.slot,0);
  const converted = Buffer.from(image.jpeg,"base64");
  assert.notDeepEqual(converted,original);
  const info = await sharp(converted).metadata();
  assert.deepEqual([info.format,info.width,info.height,info.exif,info.icc],["jpeg",640,320,undefined,undefined]);
  assert.ok(f.relay.requests.every(row => Object.keys(row).length === 1 && (row.token || row.code)));
  f.source.write("/v1/block",viewer,{ subject:author.subject,blocked:true });
  assert.equal((await f.request("publication-query",{ query })).totalItems,0);
  await f.request("publication-detail",{ id },404);
  await f.request("publication-image",{ id,slot:0 },404);
});

test("严格同源、版本、16 KiB 上限、公开编号与字段白名单，旧标签不能借用同账号新 Cookie", async t => {
  const f = await fixture(t);
  const id = f.publish();
  await f.request("publication-query",{ query },403,{ Origin: origin });
  await f.request("publication-query",{ query },401,{ Cookie:"" });
  await f.request("publication-query",{ query },405,{},"GET");
  await f.request("publication-query",{ query:{ ...query,privateId } },400);
  await f.request("publication-query",{ query:"x".repeat(16384) },413);
  await f.request("publication-detail",{ id,eligible:true },400);
  await f.request("publication-detail",{ id:privateId },400);
  await f.request("publication-image",{ id:privateId,slot:0 },400);
  await f.request("publication-image",{ id,slot:-1 },400);
  await f.request("publication-image",{ id,slot:0 },404);
  await f.request("publication-detail",{ id },401,{ "X-Lemo-Subject":author.subject });
  await f.request("publication-detail",{ id },401,{ "X-Lemo-Revision":"" });
  const current = await f.login();
  assert.notEqual(current.revision,f.session.revision);
  for (const [path,body] of [["query",{ query }],["detail",{ id }],["image",{ id,slot:0 }]]) {
    await f.request("publication-" + path,body,401,{ "X-Lemo-Revision":f.session.revision });
  }
  const detail = await f.request("publication-detail",{ id });
  assert.equal(detail.images,0);
  assert.equal(detail.coverIndex,null);
  f.relay.paused = true;
  await f.request("publication-query",{ query },403);
});

test("缺少暂停状态时拒绝全部新读取，保留旧会话接口兼容性", async t => {
  const f = await fixture(t);
  const id = f.publish(await png());
  f.relay.paused = undefined;
  const session = await f.request("session",{});
  assert.equal(session.subject,viewer.subject);
  await f.request("publication-query",{ query },503);
  await f.request("publication-detail",{ id },503);
  await f.request("publication-image",{ id,slot:0 },503);
});

test("clear 仍不可见，解码失败不返回原图", async t => {
  const f = await fixture(t);
  f.publish(undefined,false);
  assert.equal((await f.request("publication-query",{ query })).totalItems,0);
  f.source.publication(author,{ metadata:{ action:"delete",id:privateId },files:[] });
  const id = f.publish(Buffer.from("broken"));
  await f.request("publication-image",{ id,slot:0 },422);
});

test("图片异步转码后二次验票，授权、稿件、屏蔽和会话任一变化都不能回图", async t => {
  const original = await png();
  for (const [name,status,change] of [
    ["授权撤销",404,f => { f.relay.allowed = false; }],
    ["稿件撤回",404,f => f.source.revokePublication(author,f.relay.ref)],
    ["双向屏蔽",404,f => f.source.write("/v1/block",author,{ subject:viewer.subject,blocked:true })],
    ["会话到期",401,f => { f.relay.valid = false; }],
    ["暂停",403,f => { f.relay.paused = true; }],
    ["二次验票缺少暂停状态",503,f => { f.relay.paused = undefined; }],
    ["同账号换票",401,f => f.login()],
  ]) await t.test(name, async child => {
    const f = await fixture(child);
    const id = f.publish(original);
    f.relay.at = f.relay.checks + 2;
    f.relay.change = () => change(f);
    await f.request("publication-image",{ id,slot:0 },status);
    assert.ok(f.relay.checks >= f.relay.at);
  });
});

test("三个图文入口与会话共用每分钟读限额", async t => {
  const now = Date.now();
  t.mock.method(Date,"now",() => now);
  const f = await fixture(t);
  const id = f.publish();
  for (let n = 0; n < 119; n++) await f.request("publication-query",{ query });
  await f.request("publication-detail",{ id },429);
  await f.request("publication-image",{ id,slot:0 },429);
});
