import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import sharp from "sharp";
import { openPublications } from "../../international/archive/publications.mjs";
import { communityStore } from "../../international/archive/store.mjs";

const owner = { subject:"a".repeat(32), eligible:true, paused:false };
const other = { ...owner, subject:"b".repeat(32) };
const id = "intl_post_photo";
const bytes = await sharp({ create:{ width:1, height:1, channels:3, background:"red" } }).png().toBuffer();
const submit = { metadata:{ action:"submit", id, coverIndex:0,
  post:{ title:"模型", excerpt:"", tags:[], board:"广场" },
  rights:{ version:1, origin:"own", grant:"view", agree:true, source:"" } },
  files:[{ mime:"image/png", bytes }] };
const remove = { metadata:{ action:"delete", id }, files:[] };
const preview = updated => ({ metadata:{ action:"preview", id, slot:0, updated }, files:[] });

function bucket() {
  const objects = new Map();
  return {
    objects, destination:"test", puts:0, reads:0,
    async put(key, value) {
      this.puts++;
      assert.match(key,/^private\/intl-photo\/[a-f0-9]{64}$/);
      if (objects.has(key)) throw Object.assign(Error(), { code:"EXISTS" });
      objects.set(key, Buffer.from(value));
    },
    async get(key, expected) {
      this.reads++;
      const value = objects.get(key);
      assert.equal(expected.size,value.length);
      assert.equal(expected.sha256,createHash("sha256").update(value).digest("hex"));
      return value;
    },
    async remove(key) { objects.delete(key); },
  };
}

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE members(subject TEXT PRIMARY KEY)");
  db.prepare("INSERT INTO members VALUES(?),(?)").run(owner.subject,other.subject);
  const remote = bucket();
  function atomic(fn) {
    db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  const { publication, media } = atomic(() => openPublications(db,remote,atomic));
  t.after(() => { media.close(); db.close(); });
  const send = (verify = () => owner) => publication(owner,submit,verify);
  return { publication, media, db, remote, send };
}

test("条件写超时后核对同一对象，重交不重传，拒绝损坏副本和跨账号读取", async t => {
  const { remote, send, publication, db } = fixture(t);
  const put = remote.put.bind(remote);
  remote.put = async (...args) => {
    assert.equal(db.isTransaction,false);
    await put(...args);
    throw Error("回执丢失");
  };
  const receipt = await send();
  assert.deepEqual(await send(),receipt);
  assert.equal(remote.puts,2);
  assert.equal(remote.objects.size,1);
  const input = preview(receipt.updated);
  await assert.rejects(publication(other,input), { status:404 });
  assert.equal(remote.reads,1);
  assert.ok((await publication(owner,input)).jpeg);
  remote.objects.values().next().value.fill(0);
  await assert.rejects(publication(owner,input), { status:503 });
});

test("半单、撤权和改稿均不能落稿，临时对象留待回收", async t => {
  const { remote, publication, send, media, db } = fixture(t);
  const get = remote.get.bind(remote);
  remote.get = async (...args) => remote.reads ? Buffer.alloc(bytes.length) : get(...args);
  await assert.rejects(publication(owner,{ ...submit, files:[...submit.files,...submit.files] },()=>owner),{ status:503 });
  remote.get = get;
  await assert.rejects(send(()=>other), { status:401 });
  await assert.rejects(send(()=>({ ...owner, paused:true })), { status:403 });
  await assert.rejects(send(()=>{
    publication(owner,{ metadata:{ action:"draft", id, post:submit.metadata.post }, files:[] });
    return owner;
  }), { status:409 });
  assert.equal(db.prepare("SELECT status FROM publication_inbox").get().status,"draft");
  assert.equal(db.prepare("SELECT count(*) n FROM publication_files").get().n,0);
  assert.equal(remote.objects.size,5);
  db.exec("UPDATE publication_cleanup SET due=0");
  await media.clean();
  assert.equal(remote.objects.size,0);
});

test("删除与同号重投隔离，清理失败后快照恢复仍可重试，不会删除新稿", async t => {
  const { remote, publication, send, media, db } = fixture(t);
  await send();
  publication(owner,remove);
  const result = await send();
  const dir = mkdtempSync(join(tmpdir(),"intl-storage-"));
  t.after(() => rmSync(dir,{ recursive:true, force:true }));
  const file = join(dir,"copy.sqlite");
  const del = remote.remove;
  remote.remove = async () => { throw Error(); };
  await media.clean();
  assert.ok(db.prepare("SELECT due FROM publication_cleanup").get().due > Date.now());
  remote.remove = del;
  await backup(db,file);
  const restored = new DatabaseSync(file);
  try {
    assert.throws(() => openPublications(restored), /原有私有存储/);
    assert.throws(() => openPublications(restored,{ ...remote,destination:"other" }), /不一致/);
    const copy = openPublications(restored,remote);
    restored.exec("UPDATE publication_cleanup SET due=0");
    await copy.media.clean();
    assert.equal(remote.objects.size,1);
    assert.ok((await copy.publication(owner,preview(result.updated))).jpeg);
    copy.media.close();
  } finally { restored.close(); }
});

test("旧稿继续本地读取，新稿须完整审核授权，读图期间撤权拦截", async t => {
  const dir = mkdtempSync(join(tmpdir(),"intl-remote-"));
  const file = join(dir,"test.db");
  const old = communityStore(file);
  old.register(owner.subject);
  old.register(other.subject);
  const oldId = "intl_post_legacy";
  const saved = old.publication(owner,{ ...submit,metadata:{ ...submit.metadata,id:oldId } });
  old.close();
  const remote = bucket();
  const store = communityStore(file,{ publicationRemote:remote });
  t.after(() => { store.close(); rmSync(dir,{ recursive:true, force:true }); });
  const legacy = preview(saved.updated);
  legacy.metadata.id = oldId;
  assert.ok((await store.publication(owner,legacy)).jpeg);
  assert.equal(remote.reads,0);
  store.publication(owner,{ metadata:{ action:"delete",id:oldId }, files:[] });
  await store.publication(owner,submit,()=>owner);
  const task = store.publicationReview(owner,{ action:"claim" });
  const { ticket, nonce } = task;
  assert.deepEqual(store.publicationReview(owner,{ action:"image",ticket,nonce,index:0 }),bytes);
  store.publicationReview(owner,{ action:"finish",ticket,nonce,results:["none","none"],error:false });
  const authority = {
    author:() => owner, review:binding => ({ ...binding,trusted:true }),
    publication:binding => ({ ...binding,allowed:true }),
  };
  const grant = store.authorizePublication(owner,{ id,ticket },authority);
  const image = () => store.publicationImage(other,grant.id,0,authority,()=>other);
  assert.ok((await image()).jpeg);
  const get = remote.get.bind(remote);
  remote.get = async (...args) => {
    store.revokePublication(owner,{ id,ticket });
    return get(...args);
  };
  await assert.rejects(image(), { status:404 });
  const reads = remote.reads;
  await assert.rejects(image(), { status:404 });
  assert.equal(remote.reads,reads);
});

test("初始无稿，慢上传不能复活已由另一单提交再撤回的同号稿件", async t => {
  const { publication, send, remote, db } = fixture(t);
  const resume = Promise.withResolvers();
  const put = remote.put.bind(remote);
  remote.put = async (...args) => {
    remote.put = put;
    await resume.promise;
    await put(...args);
  };
  const slow = send();
  await send();
  publication(owner,remove);
  resume.resolve();
  await assert.rejects(slow, { status:409 });
  assert.equal(db.prepare("SELECT count(*) n FROM publication_inbox").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM publication_cleanup").get().n,2);
  await send();
  assert.equal(db.prepare("SELECT count(*) n FROM publication_files").get().n,1);
});

test("传输共用截止条件，提交前过期则回滚整单并保留清理登记", async t => {
  const { publication, remote, db } = fixture(t);
  let valid = true;
  const request = { ensure() { if (!valid) throw Error("已超时"); } };
  const get = remote.get.bind(remote);
  remote.get = async (...args) => {
    const value = await get(...args);
    valid = false;
    return value;
  };
  await assert.rejects(publication(owner,{ ...submit,files:[...submit.files,...submit.files] },
    ()=>owner,request),{ status:503 });
  assert.equal(remote.puts,1);
  valid = true;
  remote.get = get;
  await assert.rejects(publication(owner,submit,()=>{ valid = false; return owner; },request),/超时/);
  assert.equal(db.prepare("SELECT count(*) n FROM publication_files").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM publication_cleanup").get().n,3);
});

test("快照内的对象名可回读字节相同的副本，缺失和同长度损坏均拦截", async t => {
  const { send, remote, db, media } = fixture(t);
  await send();
  const { remote_key:key, original } = db.prepare("SELECT remote_key, original FROM publication_files").get();
  const expected = { size:original.length, sha256:createHash("sha256").update(original).digest("hex") };
  const restored = await remote.get(key,expected);
  assert.deepEqual(restored,bytes);
  assert.deepEqual(await media.read(key,original),bytes);
  remote.objects.delete(key);
  await assert.rejects(media.read(key,original),{ status:503 });
  remote.objects.set(key,Buffer.alloc(bytes.length));
  await assert.rejects(media.read(key,original),{ status:503 });
  remote.objects.set(key,Buffer.from(original));
  assert.deepEqual(await media.read(key,original),bytes);
});
