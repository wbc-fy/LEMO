import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import youth from "../../backend/pb_hooks/_youth.js";
import { startPocketBase } from "./instance.mjs";

test("每日上限、夜间与强制休息按北京时间", () => {
  const now = Date.parse("2026-12-24T06:00:00+08:00"),
    m = 60000;
  const t = { day: "2026-12-24", series: 30, used: 30, untilMs: now };
  const check = (dt, cap = 60) => youth.allowance(now + dt * m, t, cap);
  assert.match(check(-1).reason, /夜间/);
  assert.match(check(0).reason, /休息10/);
  assert.equal(check(10).reason, "");
  assert.match(check(10, 30).reason, /用完/);
  assert.match(check(10, 0).reason, /暂停/);
  assert.match(check(960).reason, /夜间/);
  assert.equal(check(1440).used, 0);
});
test("分龄、监护授权与撤回", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api, superuser, dataDir } = await startPocketBase(t, { LEMO_PUSH_SECRET: randomBytes(24).toString("hex") });
  db = new DatabaseSync(join(dataDir, "data.db"));
  const password = randomBytes(20).toString("hex");
  const ok = (r) => {
    assert.equal(r.status, 200, r.body?.message);
    return r.body;
  };
  const users = "/api/collections/users/records";
  const data = (handle) => ({ handle, name: handle, password, passwordConfirm: password });
  const create = (handle, ageBand) => api.request("POST", users, { ...data(handle), ageBand });
  assert.equal((await create("ychild", "child")).status, 400);
  const child = ok(await create("yteen", "14-15"));
  assert.equal(child.name, "乐模用户");
  assert.equal(child.youthBand, undefined);
  ok(await create("yparent", "adult"));
  await superuser.create("users", { ...data("yadmin"), isAdmin: true });
  const [teen, parent, admin] = await Promise.all(
    ["yteen", "yparent", "yadmin"].map((h) => api.signIn("users", h, password)),
  );
  const run = (a, action, body = {}) =>
    a.request("POST", "/api/lemo/youth", { action, password, accountId: a.user?.id, ...body });
  assert.equal((await run(api, "status")).status, 401);
  const adult = { band: "adult", password: undefined };
  assert.equal((await run(api, "declare", adult)).status, 401);
  assert.equal((await run(admin, "declare", { ...adult, accountId: child.id })).status, 403);
  assert.equal((await run(teen, "declare", adult)).status, 403);
  assert.equal((await run(admin, "queue", { password: undefined })).status, 403);
  assert.equal((await run(parent, "family", { password: undefined })).status, 403);
  assert.equal((await run(parent, "declare", { band: "16-17", password: undefined })).status, 403);
  assert.equal((await run(teen, "invite", { password: "wrong" })).status, 403);
  assert.equal((await run(parent, "queue")).status, 403);
  assert.equal((await run(parent, "status", { accountId: child.id })).status, 403);
  await teen.request("PATCH", users + "/" + child.id, { youthBand: "adult" });
  let receipt;
  for (const kind of ["guardian", "guardianAppeal", "bullying"]) {
    const ticket = ok(
      await api.request("POST", "/api/lemo/safety", { kind, detail: "请核实临时测试中的权益问题" }),
    ).ticket;
    assert.equal(ticket.length, 32);
    if (kind === "guardian") receipt = ticket;
  }
  const safety = "/api/lemo/safety";
  const review = (body) => admin.request("POST", safety + "/review", body);
  const request = ok(await review({})).items.find((r) => r.item.kind === "guardian").item;
  const item = { id: request.id, note: "仅供复核的内部信息", reply: "已采取必要措施" };
  ok(await review({ ...item, revision: 0, decision: "restricted" }));
  const result = ok(await api.request("POST", safety, { ticket: receipt }));
  assert.equal(result.canAppeal, true);
  assert.equal(result.note, undefined);
  ok(await api.request("POST", safety, { ticket: receipt, appeal: "请复核该事件的相关处置记录" }));
  ok(await review({ ...item, revision: 2, decision: "upheld" }));
  assert.equal(ok(await api.request("POST", safety, { ticket: receipt })).canAppeal, false);

  const { band, version, cap, state } = ok(await run(teen, "status"));
  assert.equal(state, "none");
  assert.equal(cap, 60);
  const first = ok(await run(teen, "minute", { password: undefined }));
  assert.ok(first.reason === "夜间休息中" || first.seconds >= 0);
  const push = "/api/lemo/push/device";
  const prefs = { endpoint: "fcm:" + randomBytes(36).toString("hex"), activity: true };
  assert.equal((await teen.request("POST", push, prefs)).status, 403);
  ok(await create("ychange", "adult"));
  const changed = await api.signIn("users", "ychange", password);
  ok(await changed.request("POST", push, prefs));
  const younger = ok(await run(changed, "declare", { band: "16-17" }));
  assert.equal(younger.cap, 120);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_devices WHERE owner=?").get(changed.user.id).n, 0);
  assert.equal((await changed.request("POST", push, prefs)).status, 403);
  assert.equal(band, "14-15");
  assert.equal((await run(teen, "declare", { band: "adult" })).status, 403);
  for (const [a, b] of [
    [teen, parent],
    [parent, teen],
  ]) {
    const r = await a.request("POST", "/api/lemo/messages/send", { recipientId: b.user.id, text: "hello" });
    assert.equal(r.status, 403, r.body?.message);
  }
  const consent = (code) => run(parent, "consent", { code, consent: true, version });
  const old = ok(await run(teen, "invite"));
  db.exec("UPDATE lemo_youth SET expires=0");
  assert.equal((await consent(old.code)).status, 400);
  assert.equal(ok(await run(admin, "status")).band, "");
  assert.equal(ok(await run(admin, "declare", adult)).band, "adult");
  assert.equal(ok(await run(admin, "status")).required, false);
  assert.equal((await run(admin, "declare", adult)).status, 403);
  const self = ok(await run(teen, "invite"));
  ok(await run(admin, "consent", { code: self.code, consent: true, version }));
  assert.equal((await run(admin, "approve", { ref: self.ref, verified: true })).status, 403);
  ok(await run(teen, "withdraw", { ref: self.ref }));

  const { ref, code } = ok(await run(teen, "invite"));
  assert.equal((await run(parent, "consent", { code, consent: true, version: "outdated" })).status, 403);
  assert.equal((await run(parent, "consent", { code, consent: false, version })).status, 403);
  assert.notEqual(db.prepare("SELECT code FROM lemo_youth").get().code, code);
  assert.equal(ok(await consent(code)).ref, ref);
  assert.equal((await consent(code)).status, 400);
  assert.deepEqual(ok(await run(parent, "family")).items, [{ ref, state: "pending" }]);
  const pending = ok(await run(teen, "minute"));
  assert.equal(pending.cap, 60);
  assert.ok(pending.reason === "夜间休息中" || pending.seconds >= 0);
  assert.equal(ok(await run(admin, "queue")).items[0].ref, ref);
  assert.equal((await run(admin, "approve", { ref })).status, 403);
  ok(await run(admin, "approve", { ref, verified: true }));
  assert.equal(ok(await run(parent, "family")).items[0].max, 60);
  const view = ok(await run(teen, "minute"));
  assert.equal(view.state, "active");
  assert.ok(view.reason || view.seconds >= 0);
  assert.equal((await run(teen, "limit", { ref, minutes: 30 })).status, 403);
  assert.equal((await run(parent, "limit", { ref, minutes: 61 })).status, 400);
  ok(await run(parent, "limit", { ref, minutes: 0 }));
  assert.equal(ok(await run(teen, "minute")).seconds, undefined);
  ok(await run(parent, "withdraw", { ref }));
  assert.equal(ok(await run(teen, "status")).state, "none");
  assert.equal(ok(await run(teen, "minute")).cap, 0);
  db.exec("UPDATE lemo_youth_events SET at=0 WHERE action='hold'");
  assert.equal(ok(await run(teen, "status")).cap, 60);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM lemo_youth_events WHERE ref=?").get(ref).n, 4);
});
