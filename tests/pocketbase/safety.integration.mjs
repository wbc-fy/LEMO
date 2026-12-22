import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

test("投诉回执、复核与处置审计", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api: guest, superuser, dataDir } = await startPocketBase(t);
  db = new DatabaseSync(join(dataDir, "data.db"));
  async function login(handle, isAdmin) {
    const password = randomBytes(18).toString("hex");
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return guest.signIn("users", handle, password);
  }
  const user = await login("safety_user", false);
  const admin = await login("safety_mod", true);
  const path = "/api/lemo/safety";
  const submit = (body) => guest.request("POST", path, body);
  const review = (body = {}, actor = admin) => actor.request("POST", path + "/review", body);
  const ok = (res) => {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const detail = "请核实测试内容及相关证据";
  assert.equal((await review({}, guest)).status, 401);
  assert.equal((await review({}, user)).status, 403);
  const { ticket } = ok(await submit({ kind: "report", detail }));
  assert.equal(
    db.prepare("SELECT proof FROM lemo_tickets").get().proof,
    createHash("sha256").update(ticket).digest("hex"),
  );
  assert.equal((await submit({ ticket: "x".repeat(32) })).status, 400);
  assert.equal(ok(await review({ countOnly: true })).pending, 1);
  const { item } = ok(await review()).items[0];
  assert.equal(item.detail, detail);
  assert.ok(item.created > 1e12);
  const note = "仅管理员可见的核验依据";
  const reply = "核实后已移除";
  const action = { id: item.id, note, reply, revision: 0, decision: "reviewing" };
  ok(await review(action));
  assert.equal((await review(action)).status, 409);
  assert.deepEqual(ok(await submit({ ticket })), {
    status: "reviewing",
    reply: "",
    decision: "reviewing",
    canAppeal: false,
  });
  Object.assign(action, { decision: "removed", revision: 1 });
  db.exec(
    "CREATE TRIGGER fail_audit BEFORE INSERT ON lemo_ticket_events BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  assert.ok((await review(action)).status >= 400);
  db.exec("DROP TRIGGER fail_audit");
  assert.equal(ok(await submit({ ticket })).status, "reviewing");
  const results = await Promise.all([review(action), review(action)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(ok(await submit({ ticket })), {
    status: "closed",
    decision: "removed",
    reply,
    canAppeal: true,
  });
  ok(await submit({ ticket, appeal: detail }));
  assert.equal((await review({ ...action, revision: 3 })).status, 400);
  ok(await review({ ...action, revision: 3, decision: "corrected", reply: "复核后已经恢复" }));
  assert.equal((await submit({ ticket, appeal: detail })).status, 400);
  const { events } = ok(await review({ closed: true })).items[0];
  assert.deepEqual(
    events.map((r) => r.decision),
    ["reviewing", "removed", "reopened", "corrected"],
  );
  assert.equal(events[0].actor, admin.user.id);
  assert.equal(events[0].note, note);
  for (const kind of ["appeal", "complaint"]) ok(await submit({ kind, detail }));
  assert.equal((await submit({ kind: "report", detail })).status, 429);
  // 普通用户和撤权后的管理员都不能继续读取受理材料。
  assert.equal((await review({ changes:true },user)).status,403);
  await superuser.update("users",admin.user.id,{isAdmin:false});
  assert.equal((await review()).status,403);
  await superuser.update("users",admin.user.id,{isAdmin:true});
  const report = await user.create("reports", {
    reporterId: user.user.id,
    targetKind: "post",
    targetId: "case1",
    postId: "case1",
    reason: "ad",
    status: "resolved",
    resultNote: "forged",
    handlerId: user.user.id,
  });
  assert.equal(report.status, "pending");
  assert.equal(report.resultNote, "");
  assert.ok((await user.tryUpdate("reports", report.id, {status:"resolved",resultNote:reply,handleNote:note})).status >= 400);
  assert.equal((await admin.tryUpdate("reports", report.id, { status: "resolved" })).status, 400);
  const resolve = { status: "resolved", resultNote: reply, handleNote: note, targetId: "tampered" };
  db.exec("CREATE TRIGGER fail_report BEFORE INSERT ON report_audit BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.ok((await admin.tryUpdate("reports", report.id, resolve)).status >= 400);
  db.exec("DROP TRIGGER fail_report");
  assert.equal((await user.get("reports", report.id)).status, "pending");
  const done = await admin.update("reports", report.id, resolve);
  assert.equal((await user.get("reports", report.id)).handlerId, undefined);
  assert.equal(done.targetId, "case1");
  assert.equal(done.handlerId, admin.user.id);
  assert.equal(
    db.prepare("SELECT handleNote FROM report_audit WHERE action='resolved'").get().handleNote,
    note,
  );
  const audits = await user.request("GET", "/api/collections/report_audit/records");
  assert.ok(audits.status===403 || (audits.status===200 && audits.body.items.length===0));
  await superuser.create("sensitive_words", { word: "FoObar", category: "ad" });
  assert.equal((await user.tryUpdate("users", user.user.id, { bio: "Ｆoo\u200b BAr" })).status, 400);
  db.exec("ALTER TABLE sensitive_words RENAME TO offline_words");
  assert.equal((await user.tryUpdate("users", user.user.id, { bio: "普通简介" })).status, 503);
  db.exec("ALTER TABLE offline_words RENAME TO sensitive_words");
  for (const isBanned of [true, false]) await superuser.update("users", user.user.id, { isBanned });
  const { changes } = ok(await review({ changes: true }));
  assert.equal(changes[0].current, "正常");
  assert.equal(changes[1].target, user.user.id);
  assert.match(changes[1].current, /封禁/);

  // 使用真实迁移表与同一个清理函数，模拟跨过留存边界。
  const { cleanup } = await import("../../backend/pb_hooks/_safety.js").then((m) => m.default);
  const app = {
    db: () => ({
      newQuery: (sql) => ({
        bind: ({ before }) => ({
          execute: () => db.prepare(sql.replaceAll("{:before}", "?")).run(before),
        }),
      }),
    }),
  };
  db.exec("PRAGMA foreign_keys=ON");
  const closed = db.prepare("SELECT updated FROM lemo_tickets WHERE status='closed'").get();
  cleanup(app, closed.updated + 200 * 86400000);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_ticket_events").get().n, 4);
  cleanup(app, closed.updated + 201 * 86400000);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_ticket_events").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_tickets").get().n, 2);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_safety_changes").get().n, 0);
});
