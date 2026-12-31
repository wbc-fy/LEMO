import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openPublicationIntake, publicationRuntime } from "../../international/archive/publication-runtime.mjs";
import { evidencePayload, openPublicationAuthority } from "../../international/archive/publication-authority.mjs";
import { receiptPayload } from "../../international/archive/publication-review-evidence.mjs";
import { configuredStorage } from "../../international/archive/object-storage.mjs";
import { communityStore } from "../../international/archive/store.mjs";

const cli = fileURLToPath(new URL("../../international/archive/publication-runtime.mjs",import.meta.url));
const owner = "a".repeat(32);
const actor = { subject:owner, eligible:true, paused:false };
const id = "intl_post_runtime";
const hash = value => createHash("sha256").update(value).digest("hex");
// 合成测试专用，临时签名材料只在本进程内使用。
const pairs = Object.fromEntries(["author","review","publication","receipt"].map(role =>
  [role,generateKeyPairSync("ed25519")]));
const publicKeys = Object.fromEntries(Object.entries(pairs).map(([role,pair]) => [role,pair.publicKey]));
const encoded = key => key.export({ type:"spki",format:"der" }).toString("base64");
const keys = Object.fromEntries(Object.entries(publicKeys).map(([role,key]) => [role,encoded(key)]));
const signed = (role,bytes) => sign(null,bytes,pairs[role].privateKey).toString("base64");

function evidence(kind,binding={ owner },revoke=false) {
  const issuedAt = Date.now();
  const record = { ...binding,kind,issuedAt,sequence:revoke ? 2 : 1,expiresAt:revoke ? null : issuedAt+60000,
    decision:revoke ? "revoke" : { author:"eligible",review:"clear",publication:"allow" }[kind] };
  return { record,signature:signed(kind,evidencePayload(record)) };
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),"lemo-runtime-"));
  const env = { DB_PATH:join(dir,"community.sqlite"), LEMO_PUBLICATION_CONFIG:join(dir,"options.json") };
  const config = { mode:"read",evidencePath:join(dir,"evidence.sqlite"),keys };
  const save = value => writeFileSync(env.LEMO_PUBLICATION_CONFIG,JSON.stringify(value));
  save(config);
  const store = communityStore(env.DB_PATH);
  const handles = [store];
  t.after(() => {
    for (const handle of handles.reverse()) handle.close();
    rmSync(dir,{ recursive:true,force:true });
  });
  store.register(owner);
  function submit(files=[]) {
    store.publication(actor,{ metadata:{ action:"submit",id,
      post:{ title:"模型",excerpt:"正文",board:"广场",tags:[] },
      rights:{ version:1,origin:"own",source:"",agree:true,grant:"view" },coverIndex:files.length ? 0 : null },files });
  }
  function run(action, data, status=0) {
    const result = spawnSync(process.execPath,[cli,action],{ env:{ ...process.env,...env },windowsHide:true,
      input:JSON.stringify(data),encoding:"utf8",timeout:15000 });
    assert.equal(result.status,status,result.stderr);
    if (status) {
      assert.equal(result.stdout,"");
      assert.ok(!result.stderr.includes(dir) && !result.stderr.includes(owner));
    } else return JSON.parse(result.stdout);
  }
  function keep(handle) { handles.push(handle); return handle; }
  const runtime = () => keep(publicationRuntime(env)).options;
  const inbox = () => keep(openPublicationIntake(env));
  return { env,config,save,store,submit,run,runtime,inbox,keep };
}

function envelope(task,images=[]) {
  const { ticket,nonce,binding,text,expires } = task;
  assert.equal(binding.ticket,ticket);
  const { record,signature } = evidence("review",binding);
  const report = { source:"service",decision:"pass",error:false,expires,nonceHash:hash(nonce),
    items:[text,...images].map(value => ({ digest:hash(value),verdict:"none" })) };
  return { nonce,envelope:{ report,record,receiptSignature:signed("receipt",receiptPayload(report,record)),
    evidenceSignature:signature } };
}

test("默认关闭，显式配置不能缺项、混库、复用公钥、接受私钥或静默创建授权库",t => {
  assert.deepEqual(publicationRuntime({}).options,{});
  assert.throws(() => publicationRuntime({ LEMO_PUBLICATION_CONFIG:"" }));
  const f = fixture(t);
  const { config,env,save,runtime } = f;
  assert.throws(runtime);
  assert.equal(existsSync(config.evidencePath),false);
  assert.deepEqual(f.run("init"),{ mode:"read" });
  f.run("init",undefined,1);
  for (const bad of [{ mode:true },{ mode:"on" },{ mode:undefined },{ extra:true },
    { evidencePath:env.DB_PATH },{ evidencePath:":memory:" },{ keys:{ ...keys,receipt:undefined } },
    { keys:{ ...keys,receipt:keys.author } },{ keys:{ ...keys,review:keys.author } },
    { keys:{ ...keys,author:"-----BEGIN PRIVATE KEY-----" } },
    { keys:{ ...keys,receipt:encoded(generateKeyPairSync("x25519").publicKey) } }]) {
    save({ ...config,...bad });
    assert.throws(runtime);
  }
  save(config);
  const options = runtime();
  assert.equal(options.publicationDiscussion,false);
  assert.deepEqual(Object.keys(options.publicationAuthority).sort(),["author","publication","review"]);
  assert.equal(options.publicationAuthority.author(owner),null);
  save({ ...config,mode:"discussion" });
  assert.equal(runtime().publicationDiscussion,true);
  assert.deepEqual(f.run("check"),{ mode:"discussion" });
});

test("离线接收双签回执，作者、审核、展示缺一不可，已打开的读取端立即响应撤权",t => {
  const f = fixture(t);
  f.run("init");
  const { publicationAuthority:authority } = f.runtime();
  const inbox = f.inbox();
  const bytes = Buffer.from("合成原件");
  f.submit([{ mime:"image/png",bytes }]);
  assert.throws(() => inbox.claim(owner));
  assert.deepEqual(f.run("receive",evidence("author")),{ accepted:true });
  const task = inbox.claim(owner);
  const { ticket,nonce,binding } = task;
  assert.deepEqual(inbox.image(owner,ticket,nonce,0),bytes);
  const packet = envelope(task,[bytes]);
  f.run("receive",evidence("review",binding),1);
  assert.equal(authority.review(binding),null);
  assert.deepEqual(f.run("receive",packet),{ state:"clear" });
  assert.equal(authority.review(binding).trusted,true);
  assert.throws(() => inbox.receive(packet));
  assert.throws(() => inbox.authorize(owner,id,ticket));
  const publication = evidence("publication",binding);
  assert.deepEqual(inbox.receive(publication),{ accepted:true });
  assert.deepEqual(inbox.receive(publication),{ accepted:false });
  const { id:publicId } = inbox.authorize(owner,id,ticket);
  const read = () => f.store.publicationDetail(actor,publicId,authority);
  assert.equal(read().item.title,"模型");
  f.save({ ...f.config,keys:{ ...keys,receipt:encoded(generateKeyPairSync("ed25519").publicKey) } });
  assert.equal(f.runtime().publicationAuthority.review(binding),null);
  inbox.receive(evidence("review",binding,true));
  assert.throws(read);
  assert.equal(authority.review(binding),null);
});

test("拒绝用历史模拟 clear 和独立单签证据拼成展示许可",t => {
  const f = fixture(t);
  const db = f.keep(openPublicationAuthority(f.config.evidencePath,publicKeys));
  f.submit();
  const { ticket,nonce } = f.store.publicationReview(actor,{ action:"claim" });
  const sql = f.keep(new DatabaseSync(f.env.DB_PATH,{ readOnly:true }));
  const { fingerprint } = sql.prepare("SELECT fingerprint FROM publication_reviews WHERE ticket=?").get(ticket);
  f.store.publicationReview(actor,{ action:"finish",ticket,nonce,results:["none"],error:false });
  const binding = { owner,id,ticket,fingerprint };
  for (const kind of ["author","review","publication"]) {
    const { record,signature } = evidence(kind,kind === "author" ? { owner } : binding);
    db.accept(record,Buffer.from(signature,"base64"));
  }
  assert.equal(db.authority.review(binding).trusted,true);
  assert.equal(f.runtime().publicationAuthority.review(binding),null);
  assert.throws(() => f.inbox().authorize(owner,id,ticket));
  const grant = f.store.authorizePublication(actor,{ id,ticket },db.authority);
  assert.throws(() => f.store.publicationDetail(actor,grant.id,f.runtime().publicationAuthority));
});

test("拒绝伪造的签名、错误的服务回执与多余字段，不生成可用审核证据",t => {
  const f = fixture(t);
  f.run("init");
  const inbox = f.inbox();
  const author = evidence("author");
  assert.throws(() => inbox.receive({ ...author,signature:"bad" }));
  assert.throws(() => inbox.receive({ ...author,extra:"模拟" }));
  inbox.receive(author);
  f.submit();
  const task = inbox.claim(owner);
  const packet = envelope(task);
  packet.envelope.receiptSignature = packet.envelope.evidenceSignature;
  assert.throws(() => inbox.receive(packet));
  assert.equal(f.runtime().publicationAuthority.review(task.binding),null);
  assert.throws(() => inbox.receive(envelope(task)));
});

test("离线 check 检查私有配置及库绑定，无网络、无自动绑定或静默退回", t => {
  const f = fixture(t);
  f.run("init");
  const path = f.env.DB_PATH + ".json";
  const config = { accountId:"a".repeat(32), bucket:"test-local",accessKeyId:"b".repeat(32),secretAccessKey:"c".repeat(64) };
  f.env.LEMO_PUBLICATION_R2_CONFIG = path;
  writeFileSync(path,"{}");
  f.run("check",undefined,1);
  writeFileSync(path,JSON.stringify(config));
  f.run("check");
  const authority = f.env.LEMO_PUBLICATION_CONFIG;
  delete f.env.LEMO_PUBLICATION_CONFIG;
  assert.equal(f.run("check").storage,"unbound");
  communityStore(f.env.DB_PATH,{ publicationRemote:configuredStorage(f.env) }).close();
  assert.equal(f.run("check").storage,"bound");
  writeFileSync(path,JSON.stringify({ ...config,bucket:"another" }));
  f.run("check",undefined,1);
  f.env.LEMO_PUBLICATION_CONFIG = authority;
  f.run("check",undefined,1);
  delete f.env.LEMO_PUBLICATION_R2_CONFIG;
  f.run("check",undefined,1);
});
