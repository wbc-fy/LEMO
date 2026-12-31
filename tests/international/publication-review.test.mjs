import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { once } from "../../scripts/green-review.mjs";
import { communityStore } from "../../international/archive/store.mjs";

const alice = { subject: "a".repeat(32), eligible: true, paused: false };
const bob = { ...alice, subject: "b".repeat(32) };
const id = "intl_post_review";
const post = { title: "图文标题", excerpt: "正文", tags: ["教程"], siteTags: ["笔记"], board: "广场" };
const rights = { version: 1, origin: "adapt", source: "原作者出处说明", grant: "view", agree: true };
const images = ["red","blue"].map(value => ({ mime: "image/png", bytes: Buffer.from(value) }));
const claim = { action: "claim" };
const image = ({ticket,nonce}, index) => ({ action: "image", ticket, nonce, index });
const finish = ({ticket,nonce}, results = ["none"], error = false) =>
  ({ action: "finish", ticket, nonce, results, error });

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "lemo-review-"));
  const file = join(dir, "community.sqlite");
  let store = communityStore(file);
  const sql = new DatabaseSync(file);
  t.after(() => {
    sql.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  store.register(alice.subject);
  store.register(bob.subject);
  const send = (metadata, files = [], actor = alice) => store.publication(actor, { metadata, files });
  return {
    sql, send,
    restart() { store.close(); store = communityStore(file); },
    submit(files = [], actor = alice, key = id) {
      send({ action: "submit", id: key, post, rights, coverIndex: files.length ? 0 : null }, files, actor);
    },
    call: (request, actor = alice) => store.publicationReview(actor, request),
    checkPrivate(state) {
      const record = sql.prepare("SELECT state,nonce_hash FROM publication_reviews WHERE owner=? AND id=?").get(alice.subject,id);
      assert.equal(record.state, state);
      assert.equal(record.nonce_hash, "");
      const item = send({ action: "inspect", id });
      assert.equal(item.status, "pending");
      assert.equal("state" in item, false);
      assert.deepEqual(store.feed({ ...alice, admin: true }).posts, []);
      assert.deepEqual(store.feed(bob).posts, []);
    },
  };
}

test("原 once 逐项审核正文、标签、来源和顺序原图，成功后仍为私有待审", async t => {
  const { send, submit, call, restart, checkPrivate } = fixture(t);
  send({ action: "draft", id: "intl_draft_1", post });
  assert.equal(await once(call, {}), "idle");
  submit(images);
  const seen = [];
  const ai = {
    text(value) { seen.push(value); return "none"; },
    image(bytes, check) { check(); seen.push(bytes.toString()); return "none"; },
  };
  assert.equal(await once(call, ai), "clear");
  assert.deepEqual(seen, ["图文标题\n正文\n广场\n教程\n笔记\n原作者出处说明", "red", "blue"]);
  restart();
  submit(images);
  assert.equal(await once(call, ai), "idle");
  checkPrivate("clear");
  assert.throws(() => send(claim));
});

test("原 once 文字风险、图片风险、异常和纯文字均按实际结果结束，不补审或公开", async t => {
  for (const [text, photo, state, reads] of [
    ["manual", "none", "risk", 0], ["none", "manual", "risk", 1],
    ["none", "throw", "error", 1], ["none", "none", "clear", 0],
  ]) {
    const { submit, call, checkPrivate } = fixture(t);
    submit(state === "clear" ? [] : images);
    let count = 0;
    const result = await once(call, {
      text: () => text,
      image() {
        count++;
        if (photo === "throw") throw Error("offline");
        return photo;
      },
    });
    assert.equal(result, state);
    assert.equal(count, reads);
    assert.equal(call(claim), null);
    checkPrivate(state);
  }
});

test("同号不同账号隔离，每步重新核对资格、暂停和票据，拒绝越序、并发重复与重放", t => {
  const { call, submit, restart, sql } = fixture(t);
  submit(images);
  submit(images, bob);
  assert.throws(() => call(claim, { ...alice, paused: true }));
  assert.throws(() => call({ ...claim, subject: alice.subject }));
  const job = call(claim);
  assert.deepEqual(Object.keys(job).sort(), ["expires","images","nonce","text","ticket"]);
  assert.equal(call(claim), null);
  assert.notEqual(call(claim,bob).ticket, job.ticket);
  assert.doesNotMatch(JSON.stringify(sql.prepare("SELECT * FROM publication_reviews").all()), new RegExp(job.nonce));
  restart();
  for (const actor of [bob, { ...alice, paused: true }, { ...alice, eligible: false }, { subject: alice.subject }]) {
    assert.throws(() => call(image(job,0),actor));
    assert.throws(() => call(finish(job),actor));
  }
  assert.throws(() => call({ ...image(job,0), nonce: "0".repeat(48) }));
  assert.throws(() => call(image(job,1)));
  assert.deepEqual(call(image(job,0)),images[0].bytes);
  assert.throws(() => call(image(job,0)));
  assert.deepEqual(call(image(job,1)),images[1].bytes);
  const result = finish(job, ["none","none","none"]);
  assert.equal(call(result).state, "clear");
  assert.throws(() => call(result));
  assert.throws(() => call(image(job,0)));
});

test("即使回执称全通过也须实际取齐图，缺项、多项、空洞和不明确的错误标志均不通过", t => {
  for (const [results, read, error] of [
    [["none","none","none"], false, false], [["none","none"],true,false],
    [Array(4).fill("none"),true,false], [new Array(3),true,false],
    [["none","none","none"],true,null], [["none","manual","none"],true,false],
  ]) {
    const { submit, call, checkPrivate } = fixture(t);
    submit(images);
    const job = call(claim);
    if (read) { call(image(job,0)); call(image(job,1)); }
    assert.equal(call(finish(job,results,error)).state, "risk");
    checkPrivate("risk");
  }
});

test("到期拒绝取图和回执，撤稿后同一时刻同号同内容重投仍需新票", t => {
  const { submit, call, send, checkPrivate } = fixture(t);
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  submit(images);
  const old = call(claim);
  send({ action: "delete", id });
  submit(images);
  const fresh = call(claim);
  assert.notEqual(fresh.ticket,old.ticket);
  assert.throws(() => call(image(old,0)));
  assert.throws(() => call(finish(old)));
  Date.now.mock.mockImplementation(() => fresh.expires);
  assert.throws(() => call(image(fresh,0)));
  assert.throws(() => call(finish(fresh)));
  assert.equal(call(claim), null);
  checkPrivate("expired");
});

test("已有收稿库自动补表，两连接只可领取和确认一次，回执不能借用旧身份", t => {
  const { submit, sql, call, restart, checkPrivate } = fixture(t);
  submit();
  sql.exec("DROP TABLE publication_reviews");
  restart();
  const other = communityStore(sql.prepare("PRAGMA database_list").get().file);
  try {
    const job = call(claim);
    assert.equal(other.publicationReview(alice, claim), null);
    assert.throws(() => other.publicationReview(bob, finish(job)));
    assert.equal(other.publicationReview(alice, finish(job)).state, "clear");
    assert.throws(() => call(finish(job)));
    checkPrivate("clear");
  } finally { other.close(); }
});

test("原 once 审核途中作者撤稿同号重投，旧回执不能处理新稿", async t => {
  const { submit, call, send, checkPrivate } = fixture(t);
  submit();
  await assert.rejects(once(call, { text() {
    send({ action: "delete", id });
    submit();
    return "none";
  }}), /失效/);
  assert.equal(await once(call, { text: () => "manual" }), "risk");
  checkPrivate("risk");
});

test("同批先坏后好，原 once 明确返回可继续的错误，下一轮领取好稿而非误报空队列", async t => {
  const { submit, call, sql, checkPrivate } = fixture(t);
  submit(images);
  submit([],alice,"intl_post_z");
  sql.exec("UPDATE publication_files SET original=x'01' WHERE slot=0");
  const ai = { text: () => "none" };
  await assert.rejects(once(call,ai), { code: "REVIEW_NEXT" });
  checkPrivate("error");
  assert.equal(sql.prepare("SELECT count(*) n FROM publication_reviews").get().n, 1);
  assert.equal(await once(call,ai), "clear");
  assert.equal(await once(call,ai), "idle");
  checkPrivate("error");
});

test("重算原件与正文指纹，损坏稿件留待核查且不阻塞新稿", t => {
  const { submit, call, sql, checkPrivate } = fixture(t);
  submit(images);
  sql.exec("UPDATE publication_files SET original=x'01' WHERE slot=0");
  assert.throws(() => call(claim), { code: "REVIEW_NEXT" });
  checkPrivate("error");
  submit(images,alice,"intl_post_next");
  const job = call(claim);
  call(image(job,0));
  sql.exec("UPDATE publication_files SET original=x'02' WHERE slot=1");
  assert.throws(() => call(image(job,1)));
  sql.prepare("UPDATE publication_files SET original=? WHERE slot=1").run(images[1].bytes);
  call(image(job,1));
  sql.exec("UPDATE publication_inbox SET content=replace(content,'正文','改稿')");
  assert.throws(() => call(finish(job,["none","none","none"])));
  assert.equal(sql.prepare("SELECT count(*) n FROM publication_reviews WHERE state='clear'").get().n,0);
});
