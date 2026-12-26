import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import duty from "../../backend/pb_hooks/_duty.js";
import { startPocketBase } from "./instance.mjs";

test("北京时间零点切换", () => {
  assert.equal(duty.dayOf(Date.parse("2026-12-31T15:59:59Z")), "2026-12-31");
  assert.equal(duty.dayOf(Date.parse("2026-12-31T16:00:00Z")), "2027-01-01");
});
test("履职由本人确认，事件闭环、提醒、导出和留存隔离", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api, superuser, dataDir } = await startPocketBase(t);
  db = new DatabaseSync(join(dataDir, "data.db"));

  const password = randomBytes(20).toString("hex");
  async function create(handle, isAdmin) {
    await superuser.create("users", { handle, name: handle, isAdmin, password, passwordConfirm: password });
    return api.signIn("users", handle, password);
  }
  const admin = await create("dutyadmin", true),
    user = await create("dutyuser", false);
  const run = (body = {}, a = admin) =>
    a.request("POST", "/api/lemo/patrol", { accountId: a.user?.id, action: "duty", ...body });
  const ok = (r) => {
    assert.equal(r.status, 200, r.body?.message);
    return r.body;
  };
  assert.equal((await run({}, user)).status, 403);
  assert.equal((await run({ accountId: user.user.id })).status, 403);
  const { day, checks } = ok(await run());
  assert.equal(checks, 0);
  const inspect = {
    action: "inspect",
    day,
    scope: "公开评论",
    count: 0,
    note: "本次队列为空",
    outcome: "clear",
    confirmed: true,
  };
  for (const change of [
    { day: "2001-01-01" },
    { confirmed: false },
    { outcome: "risk" },
    { outcome: "" },
    { note: "13900000000" },
  ])
    assert.equal((await run({ ...inspect, ...change })).status, 400);
  assert.equal(ok(await run()).checks, 0);
  ok(await run({ ...inspect, at: 1, actor: user.user.id }));
  assert.equal(ok(await run()).checks, 1);
  const incident = {
    action: "incident",
    confirmed: true,
    day,
    scope: "事件甲",
    note: "已隔离，等待复查",
    category: "bullying",
    drill: false,
  };
  assert.equal((await run({ ...incident, category: "unknown" })).status, 400);
  ok(await run(incident));
  ok(await run({ ...incident, drill: true, scope: "演练乙" }));
  const old = Date.now() - 201 * 86400000;
  db.prepare("UPDATE lemo_patrol_log SET at=? WHERE action='incident'").run(old);
  db.prepare(
    "INSERT INTO lemo_tickets(id,proof,kind,detail,created,updated) VALUES('x','z','other','不可出现在摘要',?,?)",
  ).run(old, old);
  db.prepare("INSERT INTO lemo_privacy_requests VALUES('a','b','copy','other','pending',0,?,?)").run(
    old,
    old,
  );
  const brief = ok(await run({ brief: true }));
  assert.equal(brief.open.length, 0);
  assert.ok(!JSON.stringify(brief).includes("事件甲"));
  const summary = ok(await run());
  assert.equal(summary.checks, 1);
  assert.equal(summary.open.length, 2);
  assert.ok(!JSON.stringify(summary).includes("不可出现在摘要"));
  for (const k of ["minors", "drills", "tickets", "privacy"])
    assert.equal(summary.groups.find((g) => g.kind === k).late, 1);
  const id = JSON.parse(summary.open[0].detail).caseId;
  const resolve = { action: "resolveDuty", confirmed: true, day, caseId: id, note: "已核实恢复" };
  assert.equal((await run(resolve, user)).status, 403);
  const results = await Promise.all([run(resolve), run(resolve)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(ok(await run()).open.length, 1);
  const exp = { action: "exportDuty", password, day };
  assert.equal((await run(exp, user)).status, 403);
  assert.equal((await run({ ...exp, password: "wrong" })).status, 403);
  const data = ok(await run(exp));
  assert.equal(data.items.length, 2);
  assert.equal(data.items[0].actor, admin.user.id);
  assert.equal(data.items[0].detail.count, 0);
  assert.equal(data.items[1].detail.caseId, id);
  assert.ok(!JSON.stringify(data).includes("不可出现在摘要"));
  ok(await run({ ...inspect, count: 1, outcome: "risk", category: "security" }));
  const more = ok(await run());
  assert.equal(more.groups.find((g) => g.kind === "risks").total, 1);
  assert.equal(more.groups.find((g) => g.kind === "risks").late, 0);
  assert.equal(more.groups.find((g) => g.kind === "minors").total, 0);
  const app = {
    db: () => ({
      newQuery: (sql) => ({
        bind: ({ cut }) => ({
          execute: () => db.prepare(sql.replaceAll("{:cut}", "$cut")).run({ $cut: cut }),
        }),
      }),
    }),
  };
  const count = () =>
    db.prepare("select count(*) n from lemo_patrol_log where action in ('incident','resolveDuty')").get().n;
  duty.cleanup(app, Date.now());
  assert.equal(count(), 3);
  duty.cleanup(app, Date.now() + 201 * 86400000);
  assert.equal(count(), 1);
});
