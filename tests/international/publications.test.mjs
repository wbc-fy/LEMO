import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { crc32, deflateSync } from "node:zlib";
import sharp from "sharp";
import { createCommunityServer } from "../../international/archive/server.mjs";

const origin = "http://127.0.0.1:12001";
const communityOrigin = "http://localhost:12002";
const alice = "a".repeat(32), bob = "b".repeat(32);
const id = "intl_post_1234abcd";
const post = { title: "图文", excerpt: "测试", board: "广场", tags: [] };
const rights = { version: 1, origin: "own", agree: true, source: "", grant: "view" };
const submit = { action: "submit", id, post, coverIndex: 0, rights };
const inspect = { action: "inspect", id };

// 两张颜色不同的 1×1 RGB 图，交换顺序时即使文件名不变也应识别为不同投稿。
function pixel(r, g, b) {
  function chunk(type, data) {
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  return new Blob([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.from("00000001000000010802000000", "hex")),
    chunk("IDAT", deflateSync(Buffer.from([0, r, g, b]))),
    chunk("IEND", Buffer.alloc(0)),
  ], { type: "image/png" });
}
const photos = [pixel(255, 0, 0), pixel(0, 0, 255)];

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}

function close(server) {
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

async function fixture(t, publicationRemote) {
  const dir = await mkdtemp(join(tmpdir(), "lemo-publications-"));
  const secret = randomBytes(32).toString("hex");
  const codes = new Map(), sessions = new Map(), cookies = new Map();
  const relay = { paused: false, requests: [] };
  const bridge = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const data = JSON.parse(raw);
    relay.requests.push({ url: req.url, data });
    if (req.method !== "POST" || req.headers["x-lemo-bridge"] !== secret ||
        req.headers.authorization || req.headers.cookie) return res.writeHead(403).end();
    if (req.url === "/api/lemo/international/exchange" && codes.has(data.code)) {
      const subject = codes.get(data.code);
      codes.delete(data.code);
      const token = randomBytes(24).toString("hex");
      sessions.set(token, subject);
      return res.end(JSON.stringify({ subject, token, admin: false }));
    }
    if (req.url === "/api/lemo/international/check" && sessions.has(data.token)) {
      if (relay.pauseAt === relay.requests.length) {
        relay.entered.resolve();
        await relay.resume.promise;
      }
      if (relay.revokeAt === relay.requests.length) return res.writeHead(401).end();
      return res.end(JSON.stringify({ subject: sessions.get(data.token), paused: relay.paused, admin: false }));
    }
    res.writeHead(401).end();
  });
  let service, base;
  t.after(async () => {
    if (service?.listening) await close(service);
    await close(bridge);
    await rm(dir, { recursive: true, force: true });
    // 国内只收换票码或会话凭据，不能带稿件、图片和版权声明。
    for (const { url, data } of relay.requests) {
      assert.deepEqual(Object.keys(data), [url.endsWith("/exchange") ? "code" : "token"]);
    }
  });
  const issuer = await listen(bridge);
  async function restart() {
    if (service) await close(service);
    service = createCommunityServer({ database: join(dir, "community.sqlite"), origin, communityOrigin, issuer, secret, publicationRemote });
    base = await listen(service);
  }
  await restart();
  for (const subject of [alice, bob]) {
    const code = randomBytes(24).toString("hex");
    codes.set(code, subject);
    const res = await fetch(base + "/sso", {
      method: "POST", headers: { Origin: origin }, body: new URLSearchParams({ code }), redirect: "manual",
    });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/");
    cookies.set(subject, res.headers.get("set-cookie").split(";")[0]);
    await res.text();
  }
  async function call(subject, metadata, images = [], expected = 200, extra = {}, signal) {
    const body = new FormData();
    body.append("metadata", typeof metadata === "string" ? metadata : JSON.stringify(metadata));
    images.forEach((image, i) => body.append("photo", image, i + ".png"));
    const res = await fetch(base + "/v1/publications", {
      method: "POST", body, signal,
      headers: { Origin: communityOrigin, Cookie: cookies.get(subject), "X-Lemo-Subject": subject, ...extra },
    });
    const data = await res.json();
    assert.equal(res.status, expected, data.message);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), null);
    if (expected >= 400) assert.deepEqual(Object.keys(data), ["message"]);
    return data;
  }
  function originals() {
    const db = new DatabaseSync(join(dir, "community.sqlite"), { readOnly: true });
    try {
      return db.prepare("SELECT original FROM publication_files ORDER BY slot").all().map(row => Buffer.from(row.original));
    } finally { db.close(); }
  }
  async function slowUpload(subject, metadata, gate) {
    const form = new FormData();
    form.append("metadata", JSON.stringify(metadata));
    form.append("photo", photos[0], "photo.png");
    const encoded = new Response(form);
    const bytes = Buffer.from(await encoded.arrayBuffer());
    async function* chunks() {
      yield bytes.subarray(0, 10);
      await gate.promise;
      yield bytes.subarray(10);
    }
    return fetch(base + "/v1/publications", {
      method:"POST", body:chunks(), duplex:"half",
      headers:{ Origin:communityOrigin, Cookie:cookies.get(subject), "X-Lemo-Subject":subject,
        "Content-Type":encoded.headers.get("content-type") },
    });
  }
  return { call, relay, restart, originals, slowUpload };
}

test("私有预览只返回本人当前版本的静态缩略图，撤稿后不可再读", async t => {
  const { call } = await fixture(t);
  const png = await sharp({ create: { width: 1280, height: 240, channels: 3, background: "red" } })
    .withMetadata().png().toBuffer();
  const { updated } = await call(alice, submit, [new Blob([png], {type:"image/png"}), photos[1]]);
  const preview = { action: "preview", id, updated, slot: 0 };
  await call(bob, preview, [], 404);
  await call(alice, { ...preview, author: alice }, [], 400);
  await call(alice, { ...preview, updated: updated + 1 }, [], 409);
  await call(alice, { ...preview, slot: -1 }, [], 400);
  await call(alice, { ...preview, slot: 2 }, [], 404);
  const result = await call(alice, preview);
  assert.deepEqual(Object.keys(result).sort(), ["id", "jpeg", "slot", "updated"]);
  const image = await sharp(Buffer.from(result.jpeg, "base64")).metadata();
  assert.deepEqual([image.format, image.width, image.height, image.exif, image.icc], ["jpeg",640,120,undefined,undefined]);
  assert.notEqual((await call(alice, { ...preview, slot: 1 })).jpeg, result.jpeg);
  await call(alice, { action: "delete", id });
  await call(alice, preview, [], 404);
});

test("损坏的图片不返回原件，文字和列表仍可读取", async t => {
  const { call } = await fixture(t);
  const bad = photos[0].slice(0, 20, "image/png");
  const { updated } = await call(alice, submit, [bad]);
  await call(alice, { action: "preview", id, updated, slot: 0 }, [], 422);
  const result = await call(alice, { action: "list" });
  assert.equal(result.items[0].post.title, post.title);
  assert.doesNotMatch(JSON.stringify(result), /base64|original|jpeg/);
});

test("图文投稿待审，重试幂等，重开后保留封面和内容，不得用同一编号替换稿件", async t => {
  const { call, restart, originals } = await fixture(t);
  const first = await call(alice, submit, photos);
  assert.deepEqual([first.id, first.status, first.images, first.coverIndex], [id, "pending", 2, 0]);
  assert.deepEqual(await call(alice, submit, photos), first);
  await call(alice, { ...submit, post: { ...post, title: "改稿" } }, photos, 409);
  await call(alice, submit, [...photos].reverse(), 409);
  await restart();
  const row = await call(alice, inspect);
  assert.deepEqual(originals(), await Promise.all(photos.map(async f => Buffer.from(await f.arrayBuffer()))));
  assert.deepEqual([row.id, row.status, row.images, row.coverIndex], [id, "pending", 2, 0]);
  assert.equal(row.post.title, post.title);
  assert.equal(row.post.excerpt, post.excerpt);
  assert.deepEqual(await call(alice, submit, photos), first);
  assert.deepEqual((await call(bob, { action: "list" })).items, []);
  assert.equal((await call(alice, { action: "list" })).items.length, 1);
  await call(alice, { action: "dropDraft", id }, [], 409);
  await call(bob, { action: "delete", id });
  assert.equal(originals().length, 2);
  await call(alice, { action: "delete", id });
  assert.equal(originals().length, 0);
  await call(alice, inspect, [], 404);
});

test("草稿隔离，同名投稿不串号，拒绝旧标签页和跨站写入", async t => {
  const { call } = await fixture(t);
  await call(alice, inspect, [], 404);
  const draft = { action: "draft", id, post: { ...post, title: "私人草稿" } };
  await call(alice, draft, [], 401, { "X-Lemo-Subject": bob });
  await call(alice, draft, [], 403, { Origin: origin });
  await call(alice, inspect, [], 404);
  assert.equal((await call(alice, draft)).status, "draft");
  await call(bob, inspect, [], 404);
  assert.equal((await call(bob, submit, photos)).status, "pending");
  const own = await call(alice, inspect);
  assert.deepEqual([own.status, own.images, own.post.title], ["draft", 0, draft.post.title]);
  assert.equal((await call(bob, inspect)).post.title, post.title);
});

test("非法元数据、伪造作者、越界封面和暂停投稿均不落稿", async t => {
  const { call, relay } = await fixture(t);
  await call(alice, "{", photos, 400);
  await call(alice, { ...submit, id: "local_1234abcd" }, photos, 400);
  relay.revokeAt = relay.requests.length + 2;
  await call(alice, { ...submit, coverIndex: null }, [], 401);
  await call(alice, inspect, [], 404);
  await call(alice, { ...submit, author: bob }, photos, 400);
  await call(alice, { ...submit, post: { ...post, authorId: bob } }, photos, 400);
  await call(alice, { ...submit, coverIndex: photos.length }, photos, 400);
  relay.paused = true;
  await call(alice, submit, photos, 403);
  relay.paused = false;
  await call(alice, inspect, [], 404);
});

test("私有副本传输后重验会话，上传失败不落库，预览失败不返回原图", async t => {
  const objects = new Map();
  let reads = 0;
  const remote = {
    destination:"local",
    async put(key, value) { objects.set(key, Buffer.from(value)); },
    async get(key) { reads++; return objects.get(key); },
    async remove(key) { objects.delete(key); },
  };
  const { call, relay, restart, originals } = await fixture(t, remote);
  await call(alice, { ...submit, rights:null }, photos, 400);
  assert.equal(objects.size,0);
  relay.revokeAt = relay.requests.length + 3;
  await call(alice, submit, photos, 401);
  assert.deepEqual(originals(),[]);
  const { updated } = await call(alice, submit, photos);
  assert.deepEqual(originals(), await Promise.all(photos.map(async p => Buffer.from(await p.arrayBuffer()))));
  await restart();
  const preview = { action:"preview", id, updated, slot:0 };
  const before = reads;
  await call(bob, preview, [], 404);
  assert.equal(reads,before);
  relay.revokeAt = relay.requests.length + 3;
  await call(alice, preview, [], 401);
  assert.ok((await call(alice, preview)).jpeg);
  objects.clear();
  await call(alice, preview, [], 503);
  await call(alice, { action:"delete",id });
  await call(alice, preview, [], 404);
});

test("断线中止对象传输和重试，两个名额归还，旧上传不能落库", { timeout:15000 }, async t => {
  const started = Promise.withResolvers(), stopped = Promise.withResolvers();
  let calls = 0, aborted = 0;
  const remote = {
    destination:"local",
    async put(key,value,signal) {
      if (++calls === 2) started.resolve();
      return new Promise((_,reject) => signal.addEventListener("abort", () => {
        if (++aborted === 2) stopped.resolve();
        reject(Error("断线"));
      },{once:true}));
    },
  };
  const { call,originals } = await fixture(t, remote);
  const controller = new AbortController();
  const attempts = [alice,bob].map(actor =>
    assert.rejects(call(actor,submit,photos,200,{},controller.signal), { name:"AbortError" }));
  await started.promise;
  controller.abort();
  await Promise.all([...attempts,stopped.promise]);
  await call(alice,inspect,[],404);
  assert.equal(calls,2);
  assert.deepEqual(originals(),[]);
});

for (const stage of ["接收表单","首次验票","二次验票"]) {
  test(stage + "期间同号新稿提交又撤回，旧请求不能重新落稿或传图", { timeout:15000 }, async t => {
    const objects = new Map();
    const remote = {
      destination:"local",
      async put(key,value) { objects.set(key,Buffer.from(value)); },
      async get(key) { return objects.get(key); },
      async remove(key) { objects.delete(key); },
    };
    const { call,relay,originals,slowUpload } = await fixture(t,remote);
    const gate = Promise.withResolvers();
    relay.entered = Promise.withResolvers();
    relay.resume = Promise.withResolvers();
    relay.pauseAt = relay.requests.length + (stage === "二次验票" ? 2 : 1);
    const slow = slowUpload(alice,submit,gate);
    if (stage !== "接收表单") gate.resolve();
    await relay.entered.promise;
    if (stage === "接收表单") relay.resume.resolve();
    try {
      await call(alice,submit,[photos[1]]);
      await call(alice,{ action:"delete",id });
    } finally {
      gate.resolve();
      relay.resume.resolve();
    }
    const response = await slow;
    assert.equal(response.status,409);
    assert.match((await response.json()).message,/撤回/);
    assert.equal(objects.size,1);
    assert.deepEqual(originals(),[]);
    await call(alice,inspect,[],404);
    await call(alice,submit,[photos[0]]);
    assert.equal(objects.size,2);
  });
}

test("慢上传不受另一账号同号撤稿或本人其他稿件删除影响", { timeout:15000 }, async t => {
  const { relay,slowUpload,call } = await fixture(t);
  const gate = Promise.withResolvers();
  relay.entered = Promise.withResolvers();
  relay.resume = Promise.withResolvers();
  relay.pauseAt = relay.requests.length + 1;
  const slow = slowUpload(alice,submit,gate);
  await relay.entered.promise;
  relay.resume.resolve();
  try {
    await call(bob,{ action:"delete",id });
    await call(alice,{ action:"delete",id:"intl_post_other" });
  } finally { gate.resolve(); }
  const response = await slow;
  assert.equal(response.status,200);
  assert.equal((await response.json()).id,id);
});
