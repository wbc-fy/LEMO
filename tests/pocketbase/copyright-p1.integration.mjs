import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

test("版权处置、指纹、补证、处罚和撤销", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const {
    api: guest,
    superuser,
    dataDir,
  } = await startPocketBase(t, { LEMO_COPYRIGHT_REQUIRED: "1", LEMO_TICKET_WRITE: "50" });
  db = new DatabaseSync(join(dataDir, "data.db"));
  async function login(handle, isAdmin) {
    const password = randomBytes(18).toString("hex");
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return guest.signIn("users", handle, password);
  }
  const user = await login("safety_user", false);
  const admin = await login("safety_mod", true);

  const call = (actor, body) => actor.request("POST", "/api/lemo/copyright", body);
  const ok = async (actor, body) => {
    const r = await call(actor, body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };

  const owner = user.user.id;
  const password = randomBytes(18).toString("hex");
  await superuser.create("processing_workers", { email: "p1@lemo.local", password, passwordConfirm: password });
  const worker = await guest.signIn("processing_workers", "p1@lemo.local", password);
  async function part(name, sha) {
    const glbKey = "mod-parts/" + owner + "/" + name + ".glb";
    const row = await superuser.create("mod_parts", {
      authorId: owner,
      glbKey,
      title: name,
      status: "published",
      license: "original",
    });
    if (!sha) return row;
    const job = await superuser.create("upload_jobs", {
      ownerId: owner,
      partId: row.id,
      inputKey: glbKey,
      status: "pending",
      stage: "download",
    });
    const auth = { workerId: "p1", jobId: job.id, leaseMs: 60000, maxAttempts: 2 };
    const cl = await worker.request("POST", "/api/lemo/worker/jobs/claim", auth);
    assert.equal(cl.status, 200);
    const settled = await worker.request("POST", "/api/lemo/worker/jobs/settle", {
      ...auth,
      leaseToken: cl.body.job.leaseToken,
      status: "succeeded",
      sourceSha: sha,
      originalBytes: 300,
      outputKey: glbKey.replace(".glb", ".processed.v1.glb"),
      pieces: 1,
    });
    assert.equal(settled.status, 200, JSON.stringify(settled.body));
    return superuser.get("mod_parts", row.id);
  }
  const a = await part("历史零件"),
    sha = "a".repeat(64);
  const files = await ok(admin, { action: "files" });
  assert.ok(files.files.some((f) => f.id === a.id));
  assert.equal((await call(user, { action: "files" })).status, 403);
  const note = "管理员查看创作存档",
    reply = "请提供创作记录";
  await ok(admin, { action: "flag", id: a.id, updated: a.updated, note });
  assert.equal((await guest.get("mod_parts", a.id)).rightsReview, "legacy");
  const signed = await user.update("mod_parts", a.id, {
    rightsReview: "",
    rightsPayload: JSON.stringify({ version: 1, agree: true, grant: "print", origin: "own", source: "" }),
  });
  assert.equal(signed.rightsReview, "legacy");
  await ok(admin, { action: "clear", id: a.id, updated: signed.updated, note });
  const b = await part("指纹样例", sha);
  const same = await part("另一份相同文件", sha);
  const claim = async (target) =>
    ok(guest, {
      action: "submit",
      kind: "mod_parts",
      target,
      identity: "原作者",
      work: "原始作品名称",
      contact: "test@example.org",
      evidence: "原创设计记录和证明",
      agree: true,
    });
  const first = await claim(b.id);
  const act = (action, id, revision) => ({ action, id, revision, note, reply, confirm: true, penalty: "auto" });
  assert.equal((await ok(admin, { action: "inbox" })).pending, 1);
  assert.equal((await call(user, act("uphold", first.id, 0))).status, 403);
  await ok(admin, act("hide", first.id, 0));
  await ok(admin, act("uphold", first.id, 1));
  assert.equal((await ok(admin, { action: "inbox" })).pending, 0);
  assert.equal((await ok(user, { action: "inbox" })).history.count, 1);
  const repeated = await part("改名重复样例", sha);
  assert.equal(repeated.rightsReview, "match");
  assert.equal(repeated.status, "pending");
  assert.notEqual((await superuser.tryUpdate("mod_parts", repeated.id, { status: "published" })).status, 200);
  const duplicate = await claim(same.id);
  await ok(admin, act("pause", duplicate.id, 0));
  await ok(admin, act("uphold", duplicate.id, 1));
  assert.equal((await ok(user, { action: "inbox" })).history.count, 1);
  await ok(admin, act("restore", duplicate.id, 2));
  const second = await claim(a.id);
  await ok(admin, act("pause", second.id, 0));
  await ok(admin, act("uphold", second.id, 1));
  assert.ok((await ok(user, { action: "inbox" })).history.partsUntil > Date.now());
  const draft = await user.create("mod_parts", {
    title: "私人草稿",
    license: "online",
    status: "draft",
    authorId: owner,
  });
  assert.equal(
    (
      await user.tryUpdate("mod_parts", draft.id, {
        status: "published",
        rightsPayload: JSON.stringify({ origin: "own", source: "", grant: "view", version: 1, agree: true }),
      })
    ).status,
    403,
  );
  await ok(user, { ...act("counter", first.id, 2), agree: true });
  await ok(user, { ...act("supplement", first.id, 3), agree: true });
  await ok(guest, {
    action: "provide",
    ticket: first.ticket,
    revision: 4,
    note: "权利人追加材料内容",
    agree: true,
  });
  const detail = await ok(admin, { action: "export", id: first.id });
  assert.equal(detail.file.sha, sha);
  assert.equal(detail.events.length, 5);
  assert.equal((await call(user, { action: "export", id: first.id })).status, 403);
  const ticket = await ok(guest, { action: "lookup", ticket: first.ticket });
  assert.doesNotMatch(JSON.stringify(ticket), /追加材料内容|管理员查看|test@example/);
  await ok(admin, act("restore", first.id, 5));
  const result = await ok(user, { action: "inbox" });
  assert.equal(result.history.count, 1);
  assert.equal(result.history.partsUntil, 0);
  assert.ok(result.notices.length > 0);
  await ok(admin, { ...act("adjust", second.id, 2), penalty: "180" });
  assert.ok((await ok(user, { action: "inbox" })).history.allUntil > Date.now());
  const body = {
    title: "广场稿件",
    kind: "text",
    board: "广场",
    authorId: owner,
    legacyId: "p1sample",
    status: "published",
    rightsPayload: JSON.stringify({ origin: "own", source: "", grant: "view", version: 1, agree: true }),
  };
  assert.equal((await user.tryCreate("posts", body)).status, 403);
  assert.equal(
    (await user.tryCreate("posts", { ...body, board: "模型交流", legacyId: "p1forum", title: "原有板块投稿" }))
      .status,
    200,
  );
  await ok(admin, { ...act("adjust", second.id, 3), penalty: "0" });
  assert.equal((await ok(user, { action: "inbox" })).history.allUntil, 0);
  const c = await claim((await part("第三件")).id);
  db.prepare("update lemo_claims set due=1 where id=?").run(c.id);
  assert.equal((await ok(admin, { action: "inbox" })).overdue, 1);
  assert.equal((await ok(admin, { action: "list", admin: true, pending: true })).items.length, 1);
  await ok(admin, act("close", c.id, 0));
  await ok(user, { action: "seen", seq: result.notices[0].seq });
  db.prepare("UPDATE lemo_strikes SET created=1").run();
  assert.equal((await ok(user, { action: "inbox" })).history.count, 0);
});
