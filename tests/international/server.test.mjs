import assert from "node:assert/strict";
// CI 入口同时覆盖国际图文隔离、上传限额和独立持久化。
import "./object-storage.test.mjs";
import "./publication-storage.test.mjs";
import "./publication-runtime.test.mjs";
import "./publication-files.test.mjs";
import "./publications.test.mjs";
import "./publication-review.test.mjs";
import "./publication-visibility.test.mjs";
import "./publication-read.test.mjs";
import "./publication-authority.test.mjs";
import "./publication-review-evidence.test.mjs";
import "./publication-discussion.test.mjs";
import "./publication-notifications.test.mjs";
import "./publication-likes.test.mjs";
import "./publication-favorites.test.mjs";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createCommunityServer } from "../../international/archive/server.mjs";
import { communityStore } from "../../international/archive/store.mjs";

const origin = "http://127.0.0.1:12001";
const communityOrigin = "http://localhost:12002";
const formType = "application/x-www-form-urlencoded";
const cookieName = "__Host-lemo_community";
const alice = "a".repeat(32);
const bob = "b".repeat(32);
const admin = "c".repeat(32);
const token = subject => subject[0].toUpperCase().repeat(48);

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return "http://127.0.0.1:" + server.address().port;
}

async function fixture(t) {
  const secret = randomBytes(32).toString("hex");
  const codes = new Map();
  const sessions = new Map();
  const relay = { count: 0, failure: 0, paused: false, allowed: true, publishable: true, last: null,
    visible: true, closed: false, owner: false, webCode: "w".repeat(48), validParents: ["old_cmt_x"] };
  const issuer = await listen(t, createServer(async (req, res) => {
    relay.count++;
    if (req.headers["x-lemo-bridge"] !== secret || req.method !== "POST" ||
        req.headers.authorization || req.headers.cookie) return res.writeHead(403).end();
    if (relay.failure) return res.writeHead(relay.failure).end();
    let input = "";
    for await (const chunk of req) input += chunk;
    relay.last = JSON.parse(input);
    const { code, token: ticket, recipient, author, discussion, web, signout } = relay.last;
    if (req.url === "/api/lemo/international/exchange" && codes.has(code)) {
      const subject = codes.get(code);
      codes.delete(code);
      const session = { subject, admin: subject === admin, token: token(subject) };
      sessions.set(session.token, session);
      return res.end(JSON.stringify({ ...session, domesticId: "不得转发" }));
    }
    if (req.url === "/api/lemo/international/check" && sessions.has(ticket)) {
      if (author) await relay.onAuthor?.();
      const session = sessions.get(ticket);
      if (signout) sessions.delete(ticket);
      return res.end(JSON.stringify({
        ...session, paused: relay.paused,
        allowed: recipient ? relay.allowed : undefined,
        publishable: author ? relay.publishable : undefined,
        webCode: web ? relay.webCode : undefined,
        ...(discussion ? { visible: relay.visible, closed: relay.closed, owner: relay.owner,
          validParents: relay.validParents } : {}),
      }));
    }
    res.writeHead(401).end();
  }));
  const base = await listen(t, createCommunityServer({ issuer, secret, origin, communityOrigin, database: ":memory:" }));
  const cookies = new Map();

  async function call(subject, route, body, expected = 200, headers = {}) {
    const res = await fetch(base + "/v1/" + route, {
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { Origin: communityOrigin, "Content-Type": "application/json" } : {}),
        ...(subject ? { Cookie: cookies.get(subject), "X-Lemo-Subject": subject } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.headers.get("access-control-allow-origin"), null);
    if (route === "signout" && expected === 200) {
      assert.deepEqual(res.headers.getSetCookie(), [cookieName + "=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"]);
    } else assert.equal(res.headers.get("set-cookie"), null);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const data = await res.json();
    assert.equal(res.status, expected, route + " " + (data.message ?? ""));
    if (expected >= 400) assert.deepEqual(Object.keys(data), ["message"]);
    return data;
  }
  async function submit(body, subject, headers = {}) {
    const res = await fetch(base + "/sso", {
      method: "POST", body, headers: { Origin: origin, "Content-Type": formType, ...headers },
      redirect: "manual",
    });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("location"), subject ? "/" : "/?entry=failed");
    assert.equal(await res.text(), "");
    const value = cookieName + "=" + (subject ? token(subject) : "");
    assert.deepEqual(res.headers.getSetCookie(), [
      value + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + (subject ? 1800 : 0),
    ]);
    if (subject) cookies.set(subject, value);
  }
  async function enter(subject) {
    const code = randomBytes(24).toString("hex");
    codes.set(code, subject);
    await submit(new URLSearchParams({ code }), subject, { "Sec-Fetch-Dest": "document" });
    assert.deepEqual(relay.last, { code });
    const data = await call(null, "session", {}, 200, { Cookie: cookies.get(subject) });
    assert.match(data.revision, /^[0-9a-f]{32}$/);
    assert.deepEqual(data, { subject, admin: subject === admin, revision: data.revision });
    return code;
  }
  return { call, enter, base, relay, sessions, submit, cookies, feed: who => call(who, "feed") };
}

test("拒绝不安全的服务源和无效密钥，测试只允许回环 HTTP", () => {
  const options = { database: ":memory:", origin, communityOrigin, issuer: "http://127.0.0.1:12003", secret: "s".repeat(32) };
  const production = { ...options, origin: "https://lemo67.com", communityOrigin: "https://lemo67.net", issuer: "https://api.lemo67.com" };
  createCommunityServer(production).close();
  for (const bad of ["http://outside.invalid", "https://unrelated.invalid", "https://example.invalid/path", "https://user@host.invalid"]) {
    assert.throws(() => createCommunityServer({ ...options, issuer: bad }));
    assert.throws(() => createCommunityServer({ ...production, issuer: bad }));
  }
  for (const field of ["origin", "communityOrigin", "issuer"]) {
    assert.throws(() => createCommunityServer({ ...production, [field]: options[field] }));
    assert.throws(() => createCommunityServer({ ...options, [field]: production[field] }));
  }
  assert.throws(() => createCommunityServer({ ...production, origin: "https://other.invalid" }));
  assert.throws(() => createCommunityServer({ ...production, communityOrigin: "https://other.invalid" }));
  assert.throws(() => createCommunityServer({ ...options, communityOrigin: origin }));
  assert.throws(() => createCommunityServer({ ...options, secret: "short" }));
});

test("社区接口不托管页面，访问链接不会登录或更改会话", async t => {
  const { base, relay } = await fixture(t);
  for (const path of ["/", "/assets/app.js", "/?code=" + token(alice), "/sso?code=" + token(alice)]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    await res.json();
  }
  assert.equal((await fetch(base + "/sso")).status, 405);
  assert.equal(relay.count, 0);
});

test("仅国内页面表单可兑换，失败清空旧会话并跳转，凭证不进响应正文和跳转地址", async t => {
  const { base, call, enter, relay, submit, cookies } = await fixture(t);
  for (const headers of [{}, { Origin: communityOrigin }, { Origin: "null" },
    { Origin: "https://other.invalid" }, { Origin: origin, "Sec-Fetch-Dest": "iframe" }]) {
    const res = await fetch(base + "/sso", {
      method: "POST", body: new URLSearchParams({ code: token(alice) }), headers, redirect: "manual",
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
    assert.equal(res.headers.get("set-cookie"), null);
    await res.json();
  }
  const valid = "code=" + token(alice);
  for (const form of ["", "code=invalid", valid + "&admin=true", valid + "&" + valid, "x".repeat(600)]) {
    await submit(form, null);
  }
  await submit(valid, null, { "Content-Type": "application/json" });
  await call(null, "exchange", { code: token(alice) }, 404);
  assert.equal(relay.count, 0);
  const code = await enter(alice);
  await submit("code=" + code, null, { Cookie: cookies.get(alice) });
  assert.deepEqual(relay.last, { code });
  relay.failure = 503;
  await submit(valid, null, { Cookie: cookies.get(alice) });
});

test("接口拒绝跨站、旧凭证、缺少或不匹配的社区号，换号后旧页面不得代发", async t => {
  const { base, call, cookies, enter, relay, feed } = await fixture(t);
  const preflight = await fetch(base + "/v1/posts", { method: "OPTIONS", headers: { Origin: origin } });
  assert.equal(preflight.status, 405);
  assert.equal(preflight.headers.get("access-control-allow-origin"), null);
  assert.equal(preflight.headers.get("access-control-allow-methods"), null);
  await preflight.json();
  await call(null, "feed", undefined, 401);
  await call(null, "session", {}, 401);
  await call(null, "session", {}, 401, { Authorization: "Bearer " + token(alice) });
  assert.equal(relay.count, 0);
  await enter(alice);
  await enter(bob);
  const before = relay.count;
  const draft = { title: "旧账号", body: "不应提交" };
  const cookie = { Cookie: cookies.get(alice) };
  await call(alice, "session", {}, 403, { Origin: origin });
  const missing = await fetch(base + "/v1/session", {
    method: "POST", headers: { ...cookie, "Content-Type": "application/json" }, body: "{}",
  });
  assert.equal(missing.status, 403);
  await missing.json();
  await call(alice, "posts", draft, 415, { "Content-Type": "text/plain" });
  await call(alice, "session", { admin: true }, 400);
  await call(null, "posts", draft, 401, cookie);
  await call(null, "feed", undefined, 401, cookie);
  await call(alice, "feed", undefined, 401, { Authorization: "Bearer " + token(alice) });
  await call(alice, "feed", undefined, 401, { Cookie: cookie.Cookie + "; " + cookies.get(bob) });
  for (const headers of [{ Origin: origin }, { Origin: "null" }, { "Sec-Fetch-Site": "same-site" },
    { "Sec-Fetch-Site": "cross-site" }]) {
    await call(alice, "feed", undefined, 403, headers);
    await call(alice, "posts", draft, 403, headers);
  }
  assert.equal(relay.count, before);
  await call(alice, "feed", undefined, 401, { Cookie: cookies.get(bob) });
  await call(alice, "posts", draft, 401, { Cookie: cookies.get(bob) });
  await call(alice, "feed", undefined, 200, { Origin: communityOrigin, "Sec-Fetch-Site": "same-origin" });
  assert.deepEqual((await feed(bob)).posts, []);
});

test("校验请求体与权限变化，联络失败不读取、不写入", async t => {
  const { call, enter, relay, sessions } = await fixture(t);
  await enter(alice);
  await call(alice, "posts", { title: "大", body: "字".repeat(6000) }, 413);
  await call(alice, "posts", { title: "无效", body: " " }, 400);
  await call(alice, "posts", { title: "身份", body: "拒绝附带身份", author: admin }, 400);
  relay.failure = 503;
  await call(alice, "posts", { title: "拒绝", body: "不应写入" }, 503);
  await call(alice, "feed", undefined, 503);
  relay.failure = 0;
  assert.deepEqual((await call(alice, "feed")).posts, []);
  sessions.delete(token(alice));
  await call(alice, "feed", undefined, 401);
  await call(alice, "session", {}, 401);
});

test("论坛稿件与评论均先审后发，撤下后不可恢复或继续评论", async t => {
  const { call, enter, feed, sessions } = await fixture(t);
  for (const subject of [alice, bob, admin]) await enter(subject);
  await call(alice, "posts", { title: "拼装", body: "肩甲上色" });
  const [post] = (await feed(alice)).posts;
  assert.equal(post.status, "pending");
  assert.equal((await feed(bob)).posts.length, 0);
  assert.equal((await feed(admin)).posts[0].id, post.id);
  await call(bob, "comments", { postId: post.id, body: "提前回复" }, 404);
  const publish = { kind: "post", target: post.id, action: "publish" };
  await call(alice, "moderate", publish, 403);
  await call(admin, "moderate", publish);
  await call(bob, "comments", { postId: post.id, body: "请问用什么颜料？" });
  const [comment] = (await feed(bob)).posts[0].comments;
  assert.equal(comment.status, "pending");
  assert.equal((await feed(alice)).posts[0].comments.length, 0);
  await call(admin, "moderate", { kind: "comment", target: comment.id, action: "publish" });
  assert.equal((await feed(alice)).posts[0].comments[0].status, "published");
  await call(alice, "remove", { kind: "comment", target: comment.id }, 404);
  await call(alice, "report", { kind: "comment", target: comment.id, body: "请复核" });
  assert.equal((await feed(admin)).reports[0].target, comment.id);
  await call(bob, "remove", { kind: "comment", target: comment.id });
  await call(alice, "remove", { kind: "post", target: post.id });
  await call(admin, "moderate", publish, 404);
  await call(alice, "comments", { postId: post.id, body: "无效" }, 404);
  assert.deepEqual((await feed(admin)).posts, []);
  sessions.get(token(admin)).admin = false;
  assert.deepEqual((await feed(admin)).reports, []);
  await call(admin, "moderate", publish, 403);
});

test("私信仅双方可见，拉黑双向生效，举报仅向管理员披露单条", async t => {
  const { call, enter, feed } = await fixture(t);
  await enter(alice);
  const message = { recipient: bob, body: "这是一条私信" };
  await call(alice, "messages", message, 403);
  await enter(bob);
  await enter(admin);
  await call(alice, "messages", message);
  await call(alice, "messages", { ...message, body: "未举报的上下文" });
  const [row] = (await feed(bob)).messages;
  assert.equal(row.author, alice);
  assert.equal(row.body, message.body);
  assert.deepEqual((await feed(admin)).messages, []);
  const report = { kind: "message", target: row.id, body: "骚扰" };
  const hide = { kind: "message", target: row.id, action: "hide" };
  await call(admin, "moderate", hide, 404);
  await call(admin, "report", report, 404);
  await call(alice, "report", report, 404);
  await call(bob, "report", report);
  await call(bob, "report", report);
  const panel = await feed(admin);
  assert.equal(panel.reports.length, 1);
  assert.equal(panel.reports[0].excerpt, row.body);
  const [mine] = (await call(bob, "reports")).items;
  assert.deepEqual(mine, { ...report, id: panel.reports[0].id, created: mine.created, resolved: false });
  assert.ok(mine.created >= row.created);
  assert.deepEqual(await call(alice, "reports"), { items: [] });
  assert.deepEqual(await call(admin, "reports"), { items: [] });
  assert.doesNotMatch(JSON.stringify(panel), /未举报的上下文/);
  await call(admin, "moderate", hide);
  assert.equal((await feed(admin)).reports[0].status, "hidden");
  await call(admin, "moderate", { kind: "report", action: "resolve", target: panel.reports[0].id });
  assert.deepEqual((await call(bob, "reports")).items, [{ ...mine, resolved: true }]);
  assert.equal((await feed(admin)).reports.length, 0);
  assert.equal((await feed(alice)).messages.length, 1);
  assert.equal((await feed(bob)).messages.length, 1);
  await call(bob, "block", { subject: alice, blocked: true });
  assert.deepEqual((await feed(bob)).blocked, [alice]);
  assert.deepEqual((await feed(alice)).blocked, []);
  await call(alice, "messages", message, 403);
  await call(bob, "messages", { recipient: alice, body: "已拉黑" }, 403);
  await call(bob, "block", { subject: alice, blocked: false });
  await call(alice, "messages", message);
  await call(alice, "messages", message, 429);
});

test("对方撤回、资格不明时不得发送，跨境验票只带专用凭证及收件人社区编号", async t => {
  const { call, enter, feed, relay } = await fixture(t);
  await enter(alice);
  await enter(bob);
  for (const flag of [false, undefined, 1, "true"]) {
    relay.allowed = flag;
    await call(alice, "messages", { recipient: bob, body: "不向签发端上传" }, 403);
    assert.deepEqual(relay.last, { token: token(alice), recipient: bob });
  }
  assert.deepEqual((await feed(bob)).messages, []);
  assert.deepEqual(relay.last, { token: token(bob) });
});

test("应急停写期间停止新内容和审核放行，保留只读、举报、拉黑、撤回和审核处置", async t => {
  const { call, enter, feed, relay } = await fixture(t);
  for (const subject of [alice, bob, admin]) await enter(subject);
  const draft = { title: "测试", body: "待审内容" };
  await call(alice, "posts", draft);
  await call(admin, "moderate", { kind: "post", target: 1, action: "publish" });
  await call(alice, "posts", draft);
  relay.paused = true;
  await call(bob, "posts", draft, 403);
  await call(bob, "comments", { postId: 1, body: "停写" }, 403);
  await call(bob, "messages", { recipient: alice, body: "停写" }, 403);
  await call(admin, "moderate", { kind: "post", target: 2, action: "publish" }, 403);
  assert.equal((await feed(bob)).posts.length, 1);
  await call(bob, "report", { kind: "post", target: 1, body: "请核查" });
  assert.equal((await feed(admin)).reports[0].excerpt, "测试\n待审内容");
  await call(bob, "block", { subject: alice, blocked: true });
  await call(alice, "remove", { kind: "post", target: 2 });
  await call(admin, "moderate", { kind: "post", target: 1, action: "hide" });
  await call(admin, "moderate", { kind: "report", target: 1, action: "resolve" });
  assert.deepEqual((await feed(admin)).posts, []);
  relay.paused = "false";
  await call(bob, "posts", draft, 503);
  relay.paused = undefined;
  await call(bob, "posts", draft);
});

test("放行前核验实际作者，作者无资格或结果不明时不公开帖子和评论", async t => {
  const { call, enter, feed, relay } = await fixture(t);
  for (const subject of [alice, bob, admin]) await enter(subject);
  await call(alice, "posts", { title: "标题", body: "留在社区" });
  const post = { kind: "post", target: 1, action: "publish" };
  await call(admin, "moderate", { ...post, author: bob }, 400);
  await call(bob, "moderate", post, 403);
  assert.deepEqual(relay.last, { token: token(bob) });
  for (const result of [false, undefined, 1, "true"]) {
    relay.publishable = result;
    await call(admin, "moderate", post, 403);
    assert.deepEqual(relay.last, { token: token(admin), author: alice });
  }
  assert.deepEqual((await feed(bob)).posts, []);
  relay.publishable = true;
  await call(admin, "moderate", post);
  await call(bob, "comments", { postId: 1, body: "待审评论" });
  relay.publishable = false;
  await call(admin, "moderate", { kind: "comment", target: 2, action: "publish" }, 403);
  assert.deepEqual(relay.last, { token: token(admin), author: bob });
  assert.deepEqual((await feed(alice)).posts[0].comments, []);
  await call(admin, "moderate", { kind: "comment", target: 2, action: "hide" });
  assert.deepEqual(relay.last, { token: token(admin) });
});

test("核验作者时管理员被撤权、社区停写或作者撤稿，均不放行", async t => {
  const { call, enter, feed, relay, sessions } = await fixture(t);
  for (const subject of [alice, bob, admin]) await enter(subject);
  await call(alice, "posts", { title: "待复核", body: "原稿" });
  const post = { kind: "post", target: 1, action: "publish" };
  relay.onAuthor = () => { sessions.get(token(admin)).admin = false; };
  await call(admin, "moderate", post, 403);
  sessions.get(token(admin)).admin = true;
  relay.onAuthor = () => { relay.paused = true; };
  await call(admin, "moderate", post, 403);
  relay.paused = false;
  relay.onAuthor = () => call(alice, "remove", { kind: "post", target: 1 });
  await call(admin, "moderate", post, 404);
  assert.deepEqual((await feed(bob)).posts, []);
  assert.deepEqual((await feed(admin)).posts, []);
});

test("同一账号才能领取网页授权码或退出，返回不含国内资料及社区凭证", async t => {
  const { call, enter, cookies, relay } = await fixture(t);
  await enter(alice);
  await enter(bob);
  for (const route of ["web", "signout"]) {
    await call(null, route, {}, 401, { Cookie: cookies.get(bob) });
    await call(alice, route, {}, 401, { Cookie: cookies.get(bob) });
    assert.deepEqual(relay.last, { token: token(bob) });
    await call(alice, route, { subject: bob }, 400);
  }
  assert.deepEqual(await call(alice, "web", {}), { webCode: relay.webCode });
  assert.deepEqual(relay.last, { token: token(alice), web: true });
  for (const invalid of [undefined, "过短", "*".repeat(48)]) {
    relay.webCode = invalid;
    await call(alice, "web", {}, 503);
  }
  assert.deepEqual(await call(alice, "signout", {}), { ok: true });
  assert.deepEqual(relay.last, { token: token(alice), signout: true });
  await call(alice, "session", {}, 401);
  await call(bob, "session", {});
});

test("私信重发保持编号，按联系人归并、游标分页，读取和隐藏仅作用于本人", async t => {
  const { call, enter, feed, relay } = await fixture(t);
  for (const who of [alice, bob, admin]) await enter(who);
  const inbox = (who, peer = "", before = "") => call(who, "mail", { peer, before });
  const message = { recipient: bob, body: "早上好", clientToken: "test_1" };
  const sent = await call(alice, "messages", message);
  assert.equal(sent.id, 1);
  assert.ok(sent.created > 0);
  assert.deepEqual(await call(alice, "messages", message), sent);
  assert.deepEqual(relay.last, { token: token(alice), recipient: bob });
  await call(alice, "messages", { ...message, body: "同编号不同内容" }, 409);
  await call(alice, "messages", { ...message, recipient: admin }, 409);
  await call(alice, "messages", { ...message, clientToken: "" }, 400);
  const second = await call(alice, "messages", { recipient: bob, body: "第二条" });
  const third = await call(admin, "messages", message);
  const cards = await inbox(bob);
  assert.deepEqual(cards.items.map(row => [row.id, row.unread]), [[third.id, 1], [second.id, 2]]);
  assert.equal(cards.unread, 3);
  assert.equal(cards.hasMore, false);
  assert.deepEqual((await inbox(bob, "", String(second.id))).items, []);
  assert.deepEqual((await inbox(bob, alice, String(second.id))).items, [
    { ...sent, sender: alice, recipient: bob, body: message.body, read: false },
  ]);
  assert.deepEqual(await call(bob, "mail/read", { peer: alice }), { ok: true, marked: 2 });
  assert.deepEqual(await call(bob, "mail/read", { peer: alice }), { ok: true, marked: 0 });
  assert.equal((await inbox(bob)).unread, 1);
  assert.ok((await inbox(bob, alice)).items.every(row => row.read));
  assert.ok((await inbox(alice, bob)).items.every(row => !row.read));
  await call(admin, "mail/hide", { id: sent.id }, 404);
  await call(bob, "mail/hide", { id: String(third.id) });
  assert.equal((await inbox(bob)).unread, 0);
  assert.deepEqual((await feed(bob)).messages.map(row => row.id), [sent.id, second.id]);
  assert.equal((await inbox(admin, bob)).items[0].id, third.id);
  await call(bob, "report", { kind: "message", target: third.id, body: "自己已隐藏" }, 404);
  await call(alice, "mail/hide", { id: second.id });
  assert.equal((await inbox(alice)).items[0].id, sent.id);
  assert.equal((await inbox(bob)).items[0].id, second.id);
  await call(bob, "block", { subject: alice, blocked: true });
  assert.deepEqual(await call(bob, "blocks"), { blocked: [alice] });
  assert.deepEqual(await call(alice, "blocks"), { blocked: [] });
  await call(alice, "messages", message, 403);
  await call(alice, "mail", { peer: "国内编号", before: "" }, 400);
  await call(alice, "mail", { peer: bob, before: "-1" }, 400);
});

test("四种目标独立审核，授权不明或留言关闭不能放行，目标信息不从正文获取", async t => {
  const { call, enter, feed, relay } = await fixture(t);
  for (const who of [alice, bob, admin]) await enter(who);
  const ref = { kind: "owned", target: "model_1" };
  const reply = { ...ref, parent: "", replyTo: "", body: "国际留言正文" };
  const page = { ...ref, page: 1, perPage: 20 };
  for (const visible of [false, undefined, "true", 1]) {
    relay.visible = visible;
    await call(alice, "discussion", page, 404);
    await call(alice, "reply", reply, 404);
  }
  relay.visible = true;
  await call(alice, "discussion", { ...page, perPage: 201 }, 400);
  await call(alice, "reply", { ...reply, kind: "other" }, 400);
  await call(alice, "reply", { ...reply, target: { id: 1 } }, 400);
  const { id } = await call(alice, "reply", reply);
  assert.deepEqual(relay.last, { token: token(alice), discussion: ref });
  const own = await call(alice, "discussion", page);
  assert.equal(own.totalItems, 1);
  assert.equal(own.items[0].status, "pending");
  assert.deepEqual(await call(bob, "discussion", page), { items: [], totalItems: 0 });
  assert.deepEqual((await feed(alice)).pendingComments, []);
  assert.deepEqual((await feed(admin)).pendingComments, [{ ...own.items[0], ...ref }]);
  const publish = { kind: "comment", target: id, action: "publish" };
  await call(bob, "moderate", publish, 403);
  relay.closed = true;
  await call(alice, "reply", reply, 403);
  await call(admin, "moderate", publish, 403);
  assert.deepEqual(relay.last, { token: token(admin), discussion: ref, author: alice });
  relay.closed = false;
  relay.visible = false;
  await call(admin, "moderate", publish, 404);
  relay.visible = true;
  relay.publishable = false;
  await call(admin, "moderate", publish, 403);
  relay.publishable = true;
  await call(admin, "moderate", publish);
  assert.deepEqual((await feed(admin)).pendingComments, []);
  assert.equal((await call(bob, "discussion", page)).items[0].status, "published");
  for (const kind of ["kit", "post", "mod_part"]) {
    assert.equal((await call(bob, "discussion", { ...page, kind })).totalItems, 0);
    const other = await call(bob, "reply", { ...reply, kind });
    await call(admin, "moderate", { ...publish, target: other.id });
    assert.equal((await call(alice, "discussion", { ...page, kind })).totalItems, 1);
  }
  await call(bob, "report", { kind: "comment", target: id, body: "请求处理" });
  assert.equal((await feed(admin)).reports[0].excerpt, reply.body);
  await call(bob, "remove", { kind: "comment", target: id }, 404);
  relay.owner = true;
  await call(bob, "remove", { kind: "comment", target: id });
  assert.equal((await call(alice, "discussion", page)).totalItems, 0);
});

test("回复只挂同一目标的公开顶层，撤回级联，表情只提供汇总及本人状态", async t => {
  const { call, enter, relay } = await fixture(t);
  for (const who of [alice, bob, admin]) await enter(who);
  const ref = { kind: "post", target: "post_1" };
  const root = { ...ref, body: "第一层", parent: "", replyTo: "" };
  const publish = target => call(admin, "moderate", { kind: "comment", target, action: "publish" });
  const { id } = await call(alice, "reply", root);
  const child = { ...root, body: "楼中楼", parent: String(id), replyTo: alice };
  await call(bob, "reply", child, 404);
  await publish(id);
  await call(bob, "reply", { ...child, target: "post_2" }, 404);
  await call(bob, "reply", { ...child, replyTo: admin }, 404);
  const nested = await call(bob, "reply", child);
  await publish(nested.id);
  await call(alice, "reply", { ...child, parent: nested.id }, 404);
  const another = await call(alice, "reply", { ...child, replyTo: bob });
  await publish(another.id);
  const old = await call(alice, "reply", { ...root, parent: "old_cmt_x" });
  const reference = { ...ref, oldParents: ["old_cmt_x"] };
  assert.deepEqual(relay.last, { token: token(alice), discussion: reference });
  relay.validParents = [];
  await call(alice, "reply", { ...root, parent: "old_cmt_x" }, 404);
  await call(admin, "moderate", { kind: "comment", target: old.id, action: "publish" }, 404);
  assert.deepEqual(relay.last, { token: token(admin), discussion: reference, author: alice });
  relay.validParents = ["old_cmt_x"];
  await publish(old.id);
  const page = { ...ref, page: 2, perPage: 2 };
  const second = await call(bob, "discussion", page);
  assert.equal(second.totalItems, 4);
  assert.deepEqual(second.items.map(row => [row.id, row.parent]), [[nested.id, String(id)], [id, ""]]);
  const reaction = { kind: "comment", target: id, emoji: "" };
  assert.deepEqual(await call(bob, "reactions", reaction), { active: true });
  assert.deepEqual(relay.last, { token: token(bob), discussion: ref });
  await call(alice, "reactions", { ...reaction, emoji: "👍" });
  await call(alice, "reactions", { ...reaction, emoji: "不支持" }, 400);
  const snap = { likes: 1, liked: true, reactions: { "👍": 1 }, mine: {} };
  assert.deepEqual(await call(bob, "engagement", ref), { items: { [id]: snap } });
  assert.deepEqual(await call(alice, "engagement", { target: ref.target, comment: id }),
    { items: { [id]: { ...snap, liked: false, mine: { "👍": true } } } });
  await call(bob, "engagement", { target: "post_2", comment: id }, 404);
  assert.deepEqual(await call(bob, "reactions", reaction), { active: false });
  relay.paused = true;
  await call(bob, "reply", root, 403);
  await call(bob, "reactions", reaction, 403);
  relay.paused = false;
  relay.visible = false;
  await call(alice, "engagement", ref, 404);
  await call(alice, "reactions", reaction, 404);
  await call(alice, "remove", { kind: "comment", target: id });
  relay.visible = true;
  assert.deepEqual(await call(alice, "engagement", ref), { items: {} });
  assert.equal((await call(bob, "discussion", { ...page, page: 1 })).totalItems, 1);
  assert.deepEqual(relay.last, { token: token(bob), discussion: reference });
  relay.validParents = undefined;
  assert.deepEqual(await call(bob, "discussion", { ...page, page: 1 }), { items: [], totalItems: 0 });
  await call(alice, "reactions", { ...reaction, target: old.id }, 404);
});

test("升级旧库保留原帖、回复、举报和私信，重新打开后仍能按游标翻页", async t => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-community-upgrade-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "community.sqlite");
  const old = new DatabaseSync(path);
  try {
    old.exec(`CREATE TABLE members(subject TEXT PRIMARY KEY);
      CREATE TABLE entries(id INTEGER PRIMARY KEY,kind TEXT,author TEXT REFERENCES members(subject),
        created INTEGER,title TEXT,body TEXT,parent INTEGER REFERENCES entries(id),recipient TEXT,status TEXT);
      CREATE INDEX entry_author ON entries(author, created);
      CREATE TABLE reports(id INTEGER PRIMARY KEY,reporter TEXT,target INTEGER REFERENCES entries(id),
        created INTEGER,body TEXT,resolved INTEGER);
      PRAGMA user_version=1;`);
    const add = old.prepare("INSERT INTO members VALUES(?)");
    add.run(alice);
    add.run(bob);
    old.prepare("INSERT INTO entries VALUES(1,'post',?,1,'原帖','内容',NULL,NULL,'published')").run(alice);
    old.prepare("INSERT INTO entries VALUES(2,'comment',?,2,NULL,'原回复',1,NULL,'published')").run(bob);
    old.prepare("INSERT INTO reports VALUES(1,?,2,3,'请复核',0)").run(alice);
    const send = old.prepare("INSERT INTO entries VALUES(NULL,'message',?,?,NULL,'消息',NULL,?,'published')");
    for (let i = 0; i < 51; i++) send.run(alice, i, bob);
  } finally {
    old.close();
  }
  communityStore(path).close();
  const store = communityStore(path);
  try {
    const feed = store.feed({ subject: alice, admin: true });
    assert.equal(feed.posts[0].comments[0].body, "原回复");
    assert.equal(feed.reports[0].excerpt, "原回复");
    const batch = store.mail(bob, { peer: alice, before: "" });
    assert.equal(batch.items.length, 50);
    assert.equal(batch.hasMore, true);
    const tail = store.mail(bob, { peer: alice, before: String(batch.items.at(-1).id) });
    assert.deepEqual(tail.items.map(row => row.id), [3]);
    assert.equal(tail.hasMore, false);
  } finally {
    store.close();
  }
});
