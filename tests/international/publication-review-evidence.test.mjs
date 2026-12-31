import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { once } from "../../scripts/green-review.mjs";
import { communityStore } from "../../international/archive/store.mjs";
import { evidencePayload, openPublicationAuthority } from "../../international/archive/publication-authority.mjs";
import { receiptPayload } from "../../international/archive/publication-review-evidence.mjs";

const actor = { subject:"a".repeat(32), eligible:true, paused:false };
const id = "intl_post_evidence";
const files = ["red","blue"].map(value => ({ mime:"image/png", bytes:Buffer.from(value) }));
const digest = data => createHash("sha256").update(data).digest("hex");
const pairs = Object.fromEntries(["review","author","publication","service"].map(k => [k,generateKeyPairSync("ed25519")]));
const signed = (role, data) => sign(null,data,pairs[role].privateKey);
const claim = { action:"claim" };

function fixture(t, images = files) {
  const dir = mkdtempSync(join(tmpdir(),"lemo-receipts-"));
  const file = join(dir,"community.sqlite");
  const evidence = openPublicationAuthority(join(dir,"proof.sqlite"), {
    review:pairs.review.publicKey, author:pairs.author.publicKey, publication:pairs.publication.publicKey,
  });
  const receipts = new Map();
  const calls = [];
  const reviewEvidence = { receiptKey:pairs.service.publicKey, evidence,
    lookup(ticket) { calls.push(ticket); return receipts.get(ticket); } };
  const store = communityStore(file,{ reviewEvidence });
  const sql = new DatabaseSync(file);
  t.after(() => {
    sql.close();
    store.close();
    evidence.close();
    rmSync(dir,{ recursive:true,force:true });
  });
  store.register(actor.subject);
  const submit = () => store.publication(actor,{ metadata:{
    action:"submit", id, post:{ title:"模型", excerpt:"正文", board:"广场", tags:[] },
    rights:{ version:1,origin:"own",source:"",agree:true,grant:"view" }, coverIndex:images.length ? 0 : null,
  }, files:images });
  submit();
  const call = request => store.publicationReview(actor,request);
  function prepare(change = () => {}, deliver = true) {
    const { ticket,nonce,expires,text } = call(claim);
    const binding = sql.prepare("SELECT owner,id,ticket,fingerprint FROM publication_reviews WHERE ticket=?").get(ticket);
    const issuedAt = Date.now();
    const record = { ...binding, kind:"review",decision:"clear",issuedAt,expiresAt:issuedAt+60000,sequence:1 };
    const items = [text,...images.map(file => file.bytes)].map(data => ({ digest:digest(data),verdict:"none" }));
    const report = { source:"service",decision:"pass",error:false,nonceHash:digest(nonce),expires,items };
    const finish = { action:"finish",ticket,nonce,results:items.map(() => "none"),error:false };
    if (deliver) images.forEach((_,index) => call({ action:"image",ticket,nonce,index }));
    change(report,record);
    const envelope = { record,report,receiptSignature:signed("service",receiptPayload(report,record)),
      evidenceSignature:signed(record.kind,evidencePayload(record)) };
    receipts.set(ticket,envelope);
    return { binding,finish,envelope,expires };
  }
  return { call,prepare,file,store,evidence,reviewEvidence,submit,calls };
}

test("完整双签回执只产生审核证据，不授予作者资格或展示权", t => {
  const { call,prepare,store,evidence,calls } = fixture(t);
  const { binding,finish } = prepare();
  assert.deepEqual(call(finish),{ state:"clear" });
  assert.deepEqual(calls,[binding.ticket]);
  assert.deepEqual(evidence.authority.review(binding),{ ...binding,trusted:true });
  assert.equal(evidence.authority.author(actor.subject),null);
  assert.equal(evidence.authority.publication(binding),null);
  assert.throws(() => store.authorizePublication(actor,{ id,ticket:binding.ticket },evidence.authority));
  assert.equal(store.publication(actor,{ metadata:{ action:"inspect",id },files:[] }).status,"pending");
  assert.deepEqual(store.feed(actor).posts,[]);
  assert.throws(() => call(finish));
});

test("模拟 once 全 none 不得导入审核证据", async t => {
  const { call,calls } = fixture(t);
  assert.equal(await once(call,{ text:() => "none",image:() => "none" }),"error");
  assert.equal(calls.length,1);
  assert.equal(call(claim),null);
});

for (const [label,change] of Object.entries({
  模拟来源:r => r.source="mock",
  审核错误:r => r.error=true,
  人工复核:r => r.decision="manual",
  图片风险:r => r.items[2].verdict="risk",
  缺图:r => r.items.pop(),
  多图:r => r.items.push(r.items[1]),
  错序:r => r.items.splice(1,2,r.items[2],r.items[1]),
  错正文:r => r.items[0].digest=digest("other"),
  错凭据:r => r.nonceHash=digest("other"),
  错期限:r => r.expires++,
  错账号:(_,v) => v.owner="b".repeat(32),
  错稿号:(_,v) => v.id="intl_post_other",
  错票据:(_,v) => v.ticket="b".repeat(48),
  错指纹:(_,v) => v.fingerprint="b".repeat(64),
  其他授权:(_,v) => Object.assign(v,{ kind:"publication",decision:"allow" }),
  领取前签发:(_,v) => v.issuedAt-=10000,
  未来签发:(_,v) => v.issuedAt+=30000,
})) test("即使双签有效也拒绝"+label,t => {
  const { call,prepare,evidence } = fixture(t);
  const { binding,finish } = prepare(change);
  assert.deepEqual(call(finish),{ state:"error" });
  assert.equal(evidence.authority.review(binding),null);
  assert.equal(evidence.authority.publication(binding),null);
});

for (const key of ["receiptSignature","evidenceSignature"]) test("拒绝无效签名 "+key,t => {
  const { call,prepare,evidence } = fixture(t);
  const { binding,finish,envelope } = prepare();
  envelope[key][0] ^= 1;
  assert.deepEqual(call(finish),{ state:"error" });
  assert.equal(evidence.authority.review(binding),null);
});

test("审核撤权优先，旧回执不可覆盖", t => {
  const { call,prepare,evidence } = fixture(t,[]);
  const { binding,finish,envelope } = prepare();
  const revoke = { ...envelope.record,decision:"revoke",sequence:2,expiresAt:null };
  evidence.accept(revoke,signed("review",evidencePayload(revoke)));
  assert.deepEqual(call(finish),{ state:"error" });
  assert.equal(evidence.authority.review(binding),null);
});

test("过期证据和已失效的领取均不可放行", t => {
  let now = Date.now();
  t.mock.method(Date,"now",() => now);
  for (const late of [false,true]) {
    const { call,prepare,evidence } = fixture(t);
    const { binding,finish,envelope,expires } = prepare();
    now = late ? expires : envelope.record.expiresAt;
    if (late) assert.throws(() => call(finish));
    else assert.deepEqual(call(finish),{ state:"error" });
    assert.equal(evidence.authority.review(binding),null);
  }
});

test("漏读、风险、失败时不查询已签回执", t => {
  for (const mode of ["missing","risk","failure"]) {
    const { call,prepare,calls } = fixture(t);
    const { finish } = prepare(undefined,mode !== "missing");
    if (mode === "risk") finish.results[0] = "manual";
    if (mode === "failure") finish.error = true;
    assert.equal(call(finish).state,finish.error ? "error" : "risk");
    assert.deepEqual(calls,[]);
  }
});

test("暂停、撤回后同号重投不复用旧票", t => {
  const { store,call,prepare,submit,calls } = fixture(t);
  const { finish } = prepare();
  assert.throws(() => store.publicationReview({ ...actor,paused:true },finish));
  store.publication(actor,{ metadata:{ action:"delete",id },files:[] });
  submit();
  assert.notEqual(call(claim).ticket,finish.ticket);
  assert.throws(() => call(finish));
  assert.deepEqual(calls,[]);
});

test("多连接按领取时的公钥隔离，模拟任务不可升级，重连可接续", t => {
  const { file,reviewEvidence,prepare,store,submit,call } = fixture(t,[]);
  assert.throws(() => communityStore(file,{ reviewEvidence:{ ...reviewEvidence,receiptKey:pairs.service.privateKey } }));
  const plain = communityStore(file);
  const rotated = communityStore(file,{ reviewEvidence:{ ...reviewEvidence,receiptKey:pairs.author.publicKey } });
  const same = communityStore(file,{ reviewEvidence });
  try {
    const { finish } = prepare();
    for (const other of [plain,rotated]) assert.throws(() => other.publicationReview(actor,finish));
    assert.equal(same.publicationReview(actor,finish).state,"clear");
    store.publication(actor,{ metadata:{ action:"delete",id },files:[] });
    submit();
    const { ticket,nonce } = plain.publicationReview(actor,claim);
    const legacy = { ...finish,ticket,nonce };
    assert.throws(() => call(legacy));
    assert.equal(plain.publicationReview(actor,legacy).state,"clear");
    assert.equal(call(claim),null);
  } finally {
    plain.close();
    rotated.close();
    same.close();
  }
});
