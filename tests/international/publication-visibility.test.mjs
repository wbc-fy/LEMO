import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { communityStore } from "../../international/archive/store.mjs";

const person = key => ({ subject: key.repeat(32), eligible: true, paused: false });
const a = person("a"), b = person("b"), viewer = person("v");
const note = { title: "Model", excerpt: "展示正文", tags: ["教程"], board: "广场",
  kitId: "kit1", siteTags: ["内部分组"] };
const rights = { version: 1, origin: "adapt", source: "作者授权文件", grant: "view", agree: true };
const search = { kind: "search", keyword: "model", groups: [["model"]], page: 1, perPage: 10 };
const kit = { kind: "kit", kitIds: ["kit1","kit2","kit1"], tutorial: null, page: 1, perPage: 10 };
const id = "intl_post_x";
const evidence = {
  author: subject => [a,b].find(person => person.subject === subject),
  review: binding => ({ ...binding, trusted: true }),
  publication: binding => ({ ...binding, allowed: true }),
};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "lemo-visibility-"));
  const file = join(dir, "db.sqlite");
  let store = communityStore(file);
  const sql = new DatabaseSync(file);
  t.after(() => {
    sql.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const actor of [a,b,viewer]) store.register(actor.subject);
  function submit(actor, key, post = note, files = [], verdict = "none") {
    store.publication(actor, { metadata: { action: "submit", id: key, post, rights,
      coverIndex: files.length ? 0 : null }, files });
    const { ticket, nonce } = store.publicationReview(actor, { action: "claim" });
    files.forEach((_,index) => store.publicationReview(actor, { action: "image", ticket, nonce, index }));
    store.publicationReview(actor, { action: "finish", ticket, nonce,
      results: [verdict,...files.map(() => "none")], error: false });
    return { id: key, ticket };
  }
  return {
    sql, submit, get store() { return store; },
    restart() { store.close(); store = communityStore(file); },
    grant(actor, key, post = note) {
      return store.authorizePublication(actor, submit(actor, key, post), evidence).id;
    },
    read: (query = search, authority = evidence) => store.queryPublications(viewer, query, authority),
  };
}

test("单独 clear 和伪造授权均不可见，双证据绑定当次稿件，只输出独立文字字段", t => {
  const f = fixture(t);
  const request = f.submit(a,id);
  const allow = authority => f.store.authorizePublication(a,request,authority);
  assert.equal(f.read().totalItems,0);
  for (const source of [undefined, {}, { ...evidence, author: () => b },
    { ...evidence, review: binding => ({ ...binding, trusted: false }) },
    { ...evidence, publication: binding => ({ ...binding, allowed: false }) }]) {
    assert.throws(() => allow(source));
  }
  for (const field of ["owner","id","ticket","fingerprint"]) for (const key of ["review","publication"]) {
    assert.throws(() => allow({ ...evidence, [key]: binding => ({ ...evidence[key](binding), [field]: "wrong" }) }));
  }
  assert.throws(() => f.store.authorizePublication(b,request,evidence));
  assert.throws(() => f.store.authorizePublication(a,{ ...request, allowed: true }, evidence));
  const { id: publicId } = allow(evidence);
  assert.match(publicId,/^pub_[0-9a-f]{32}$/);
  assert.throws(() => allow(evidence));
  f.restart();
  const result = f.read();
  const publishedAt = result.items[0].publishedAt;
  assert.ok(Number.isSafeInteger(publishedAt) && publishedAt > 0);
  assert.deepEqual(result, { items: [{ id: publicId, status: "published", title: note.title,
    excerpt: note.excerpt, tags: note.tags, kitId: "kit1", publishedAt }], totalItems: 1, page: 1, perPage: 10 });
  for (const word of ["内部分组","授权文件",id,a.subject,request.ticket]) {
    assert.equal(f.read({ ...search, groups: [[word]] }).totalItems,0);
  }
  const inspect = key => f.store.publication(a, { metadata: { action: "inspect", id: key }, files: [] });
  assert.equal(inspect(id).status,"pending");
  assert.throws(() => inspect(publicId));
  assert.deepEqual(f.store.feed(viewer).posts, []);
});

test("双向屏蔽、作者和读者资格、可信来源及授权每次重查，私有风险稿不会被提升", t => {
  const f = fixture(t);
  const risk = f.submit(b,id,note,[],"manual");
  assert.throws(() => f.store.authorizePublication(b,risk,evidence));
  f.grant(a,id);
  for (const [by, other] of [[a,viewer],[viewer,a]]) {
    const block = blocked => f.store.write("/v1/block",by,{ subject: other.subject, blocked });
    block(true);
    assert.equal(f.read().totalItems,0);
    block(false);
    assert.equal(f.read().totalItems,1);
  }
  for (const actor of [null, { ...viewer, paused: true }, { ...viewer, eligible: false }, person("z")]) {
    assert.throws(() => f.store.queryPublications(actor,search,evidence));
  }
  assert.throws(() => f.store.queryPublications(viewer,search));
  for (const change of [{ author: () => null }, { author: () => ({ ...a, paused: true }) },
    { author: () => ({ ...a, eligible: false }) }, { publication: () => null },
    { review: binding => ({ ...binding, trusted: true, ticket: "stale" }) }]) {
    assert.deepEqual(f.read(kit,{ ...evidence, ...change }).items,[]);
  }
});

test("两份外部证据独立失效，筛掉不可见行后再计算总数和页内位置", t => {
  const f = fixture(t);
  const reviews = new Map(), releases = new Map();
  const sources = { author:evidence.author, review:x => reviews.get(x.ticket), publication:x => releases.get(x.ticket) };
  function publish(actor) {
    const ref = f.submit(actor,id);
    const binding = f.sql.prepare("SELECT owner,id,ticket,fingerprint FROM publication_reviews WHERE ticket=?").get(ref.ticket);
    reviews.set(ref.ticket,{ ...binding,trusted:true });
    assert.throws(() => f.store.authorizePublication(actor,ref,sources));
    releases.set(ref.ticket,{ ...binding,allowed:true });
    return { ...ref, publicId:f.store.authorizePublication(actor,ref,sources).id };
  }
  const first = publish(a), second = publish(b);
  const query = { ...search, perPage:1 };
  const before = f.read(query,sources);
  assert.equal(before.totalItems,2);
  const [hidden, remaining] = before.items[0].id === first.publicId ? [first,second] : [second,first];
  releases.delete(hidden.ticket);
  const after = f.read(query,sources);
  assert.equal(after.totalItems,1);
  assert.equal(after.items[0].id,remaining.publicId);
  assert.equal(f.read({ ...query,page:2 },sources).items.length,0);
  reviews.delete(remaining.ticket);
  assert.equal(f.read(kit,sources).totalItems,0);
});

test("撤回后旧授权不可重放，同号重投换票换公开编号，同号不同作者互不影响", t => {
  const f = fixture(t);
  const original = f.submit(a,id);
  const first = f.store.authorizePublication(a,original,evidence).id;
  const other = f.grant(b,id);
  assert.notEqual(first,other);
  f.store.revokePublication(b,original);
  assert.equal(f.read().totalItems,2);
  f.store.revokePublication(a,original);
  assert.throws(() => f.store.authorizePublication(a,original,evidence));
  assert.deepEqual(f.read().items.map(x => x.id),[other]);
  f.store.publication(a,{ metadata: { action:"delete",id }, files:[] });
  const next = f.submit(a,id);
  const stale = { ...evidence, publication: binding => ({ ...binding, allowed: true, ticket: original.ticket }) };
  assert.throws(() => f.store.authorizePublication(a,next,stale));
  const second = f.store.authorizePublication(a,next,evidence).id;
  assert.notEqual(first,second);
  f.store.revokePublication(a,original);
  assert.equal(f.read().totalItems,2);
  f.store.publication(a,{ metadata: { action:"delete",id }, files:[] });
  assert.deepEqual(f.read().items.map(x => x.id),[other]);
});

test("授权前重算原件指纹，授权后正文、图片、审核状态变化均立即失效", t => {
  const f = fixture(t);
  const files = [{ mime:"image/png", bytes:Buffer.from("private") }];
  const broken = f.submit(a,id,note,files);
  f.sql.exec("UPDATE publication_files SET original=x'01'");
  assert.throws(() => f.store.authorizePublication(a,broken,evidence));
  for (const [i,sql] of [
    "UPDATE publication_inbox SET content=replace(content,'正文','改稿')",
    "UPDATE publication_files SET original=x'02'",
    "DELETE FROM publication_files",
    "UPDATE publication_reviews SET state='risk'",
  ].entries()) {
    const ref = f.submit(a,id + i,note,files);
    f.store.authorizePublication(a,ref,evidence);
    assert.equal(f.read().totalItems,1);
    f.sql.prepare(sql + " WHERE id=?").run(ref.id);
    assert.equal(f.read().totalItems,0);
  }
});

test("先过滤授权再按标题层次、时间和编号稳定分页，型号并集和教程筛选不会重复计数", t => {
  const f = fixture(t);
  let now = Date.now();
  t.mock.method(Date,"now",() => now);
  const exact = f.grant(a,id);
  now++;
  const prefix = f.grant(a,id + 1,{ ...note,title:"model B",kitId:"kit2",tags:[] });
  const prefix2 = f.grant(a,id + 2,{ ...note,title:"Model C",kitId:"kit2",tags:[] });
  now++;
  const match = f.grant(a,id + 3,{ ...note,title:"A model",kitId:"kit3" });
  const body = f.grant(a,id + 4,{ ...note,title:"其他",excerpt:"Model",kitId:undefined });
  f.grant(b,id);
  const restricted = { ...evidence, author: key => key === a.subject ? a : null };
  const ids = [exact,...[prefix,prefix2].sort(),match,body];
  for (const page of [1,2,3,4]) {
    const r = f.read({ ...search,page,perPage:2 },restricted);
    assert.equal(r.totalItems,5);
    assert.deepEqual(r.items.map(x => x.id),ids.slice(2*page-2,2*page));
    if (page === 3) assert.equal(r.items[0].kitId,null);
  }
  const kits = q => f.read({ ...kit,...q },restricted);
  assert.deepEqual(kits({perPage:2}).items.map(x => x.id),[prefix,prefix2].sort());
  assert.equal(kits({page:2,perPage:2}).totalItems,3);
  assert.deepEqual(kits({tutorial:true}).items.map(x => x.id),[exact]);
  assert.equal(kits({tutorial:false}).totalItems,2);
  assert.equal(f.read({ ...search,groups:[["不存在","MODEL"],["教程"]] },restricted).totalItems,3);
  assert.equal(f.read({ ...search,groups:[["%"]] }).totalItems,0);
});

test("拒绝越界分页、空分组、私有字段和含歧义的查询", t => {
  const f = fixture(t);
  for (const change of [{ page:0 },{ page:1000001 },{ perPage:51 },{ page:1.5 },{ owner:a.subject },
    { keyword:" " },{ keyword:"a".repeat(129) },{ groups:[] },{ groups:[[]] },{ groups:[new Array(1)] },
    { groups:Array(17).fill(["a"]) },{ groups:[Array(64).fill("a"),["b"]] },{ groups:[[" a"]] }]) {
    assert.throws(() => f.read({ ...search,...change }));
  }
  for (const change of [{ kitIds:[] },{ kitIds:Array(101).fill("id") },{ tutorial:1 },{ kitIds:["id "] }])
    assert.throws(() => f.read({ ...kit,...change }));
});
