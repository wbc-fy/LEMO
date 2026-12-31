import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import sharp from "sharp";
import { evidencePayload, openPublicationAuthority } from "../../international/archive/publication-authority.mjs";
import { publicationReadFixture } from "./publication-read.test.mjs";

const binding = { owner:"a".repeat(32), id:"intl_post_a", ticket:"b".repeat(48), fingerprint:"c".repeat(64) };
const decisions = { author:"eligible", review:"clear", publication:"allow" };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),"lemo-evidence-"));
  const path = join(dir,"evidence.sqlite");
  const pairs = Object.fromEntries(Object.keys(decisions).map(kind => [kind,generateKeyPairSync("ed25519")]));
  const keys = Object.fromEntries(Object.entries(pairs).map(([kind,pair]) => [kind,pair.publicKey]));
  const opened = new Set();
  function open() {
    const db = openPublicationAuthority(path,keys);
    opened.add(db);
    return db;
  }
  const writer = open();
  t.after(() => {
    for (const api of opened) api.close();
    rmSync(dir,{ recursive:true,force:true });
  });
  function signature(record, role = record.kind) {
    return sign(null,evidencePayload(record),pairs[role].privateKey);
  }
  function record(kind, ref = binding, changes = {}) {
    const issuedAt = Date.now();
    return { kind, sequence:1, issuedAt, expiresAt:issuedAt + 60000, decision:decisions[kind],
      ...(kind === "author" ? { owner:ref.owner } : ref), ...changes };
  }
  function apply(value) {
    return writer.accept(value,signature(value));
  }
  function revoke(kind, ref = binding) {
    return apply(record(kind,ref,{ sequence:2,decision:"revoke",expiresAt:null }));
  }
  return { keys, path, writer, open, signature, record, apply, revoke };
}

test("签发用途与公钥一一绑定，拒绝错签、改写、缺字段和重复使用一把密钥", t => {
  const f = fixture(t);
  const value = f.record("review");
  assert.throws(() => openPublicationAuthority(":memory:",{ ...f.keys, review:f.keys.author }));
  assert.throws(() => openPublicationAuthority(":memory:",{ ...f.keys, author:undefined }));
  assert.throws(() => f.writer.accept(value,f.signature(value,"publication")));
  assert.throws(() => f.writer.accept({ ...value, id:"intl_post_other" },f.signature(value)));
  assert.throws(() => f.writer.accept({ ...value, extra:true },f.signature(value)));
  assert.throws(() => f.writer.accept({ ...value, fingerprint:undefined },f.signature(value)));
  assert.throws(() => f.apply({ ...value, decision:"allow" }));
  assert.throws(() => f.apply({ ...value, issuedAt:Date.now()+30000 }));
  assert.throws(() => f.apply({ ...value, issuedAt:1,expiresAt:2 }));
  assert.equal(f.writer.authority.review(binding),null);
  assert.deepEqual(Object.keys(f.writer.authority).sort(),["author","publication","review"]);
});

test("按票据精确匹配，跨连接撤销和重启后拒绝旧许可及同票复活", t => {
  const f = fixture(t);
  const reader = f.open().authority;
  for (const kind of ["review","publication"]) {
    const value = f.record(kind);
    assert.equal(f.apply(value),true);
    assert.equal(f.apply(value),false);
    assert.ok(reader[kind](binding));
    for (const field of ["owner","id","ticket","fingerprint"])
      assert.equal(reader[kind]({ ...binding,[field]:"changed" }),null);
    assert.throws(() => f.apply({ ...value, sequence:2, fingerprint:"f".repeat(64) }));
    f.revoke(kind);
    assert.equal(reader[kind](binding),null);
    assert.equal(f.open().authority[kind](binding),null);
    assert.throws(() => f.apply(value));
    assert.throws(() => f.apply(f.record(kind,binding,{sequence:3})));
  }
  f.revoke("author");
  assert.equal(reader.author(binding.owner),null);
  assert.throws(() => f.apply(f.record("author")));
  f.apply(f.record("author",binding,{sequence:3}));
  assert.equal(reader.author(binding.owner).subject,binding.owner);
});

test("撤权先于原许可到达时保留撤权记录，同票后到许可无效，其他票据不受影响", t => {
  const f = fixture(t);
  const before = f.record("publication");
  const later = { ...binding, ticket:"e".repeat(48) };
  const reader = f.open().authority;
  f.revoke("publication");
  assert.throws(() => f.apply(before));
  assert.throws(() => f.apply(f.record("publication",binding,{ sequence:2 })));
  assert.throws(() => f.apply(f.record("publication",binding,{ sequence:3 })));
  assert.equal(reader.publication(binding),null);
  f.apply(f.record("publication",later));
  assert.equal(reader.publication(later).allowed,true);
  assert.equal(reader.review(later),null);
  assert.equal(reader.author(binding.owner),null);
});

test("过期、时钟回拨到签发前和证据被改写时均拒绝读取", t => {
  const f = fixture(t);
  let now = Date.now();
  t.mock.method(Date,"now",() => now);
  const reader = f.open().authority;
  const record = f.record("publication");
  f.apply(record);
  assert.equal(reader.publication(binding).allowed,true);
  now = record.expiresAt;
  assert.equal(reader.publication(binding),null);
  now = record.issuedAt-1;
  assert.equal(reader.publication(binding),null);
  now = record.issuedAt;
  const db = new DatabaseSync(f.path);
  try {
    db.exec("UPDATE evidence SET signature=zeroblob(64)");
  } finally { db.close(); }
  assert.equal(reader.publication(binding),null);
});

test("授权来源不能复用社区业务库", t => {
  const f = fixture(t);
  const path = f.path + ".other";
  const other = new DatabaseSync(path);
  try {
    other.exec("CREATE TABLE members(subject TEXT PRIMARY KEY)");
    assert.throws(() => openPublicationAuthority(path,f.keys));
    assert.deepEqual(other.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(x => x.name),["members"]);
  } finally { other.close(); }
});

function submittedBinding(f) {
  const db = new DatabaseSync(f.database,{ readOnly:true });
  try {
    return db.prepare("SELECT owner,id,ticket,fingerprint FROM publication_reviews WHERE ticket=?").get(f.relay.ref.ticket);
  } finally { db.close(); }
}

test("模拟签名记录接入真实同源读取流程，缺少任一许可不能展示，转码期间撤权立即生效", async t => {
  for (const role of Object.keys(decisions)) await t.test(role,async child => {
    const f = fixture(child);
    const reader = f.open().authority;
    const http = await publicationReadFixture(child,true,reader);
    const bytes = await sharp({ create:{ width:4,height:3,channels:3,background:"red" } }).png().toBuffer();
    http.publish(bytes,false);
    const ref = submittedBinding(http);
    const authorize = () => http.source.authorizePublication(http.author,http.relay.ref,reader);
    for (const kind of Object.keys(decisions).filter(k => k !== role)) f.apply(f.record(kind,ref));
    assert.throws(authorize);
    f.apply(f.record(role,ref));
    const { id } = authorize();
    const query = () => http.request("publication-query",{ query:http.query });
    assert.equal((await query()).totalItems,1);
    assert.equal((await http.request("publication-detail",{id})).images,1);
    assert.ok((await http.request("publication-image",{ id,slot:0 })).jpeg);
    http.relay.at = http.relay.checks + 2;
    http.relay.change = () => f.revoke(role,ref);
    await http.request("publication-image",{ id,slot:0 },404);
    assert.equal((await query()).totalItems,0);
    await http.request("publication-detail",{id},404);
    await http.request("publication-image",{ id,slot:0 },404);
    http.source.publication(http.author,{metadata:{action:"delete",id:ref.id},files:[]});
    http.publish(bytes,false);
    assert.notEqual(http.relay.ref.ticket,ref.ticket);
    assert.throws(authorize);
  });
});
