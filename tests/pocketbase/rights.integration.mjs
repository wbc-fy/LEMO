import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

test(
  "资料交付、身份隔离、补充与撤回、管理员处理和留存",
  { timeout: 120000 },
  async (t) => {
    let db;
    t.after(() => db?.close());
    const { api, superuser, dataDir } = await startPocketBase(t);
    db = new DatabaseSync(join(dataDir, "data.db"));
    async function create(handle, isAdmin = false) {
      const password = randomBytes(18).toString("hex");
      await superuser.create("users", {
        handle,
        name: handle,
        password,
        passwordConfirm: password,
        isAdmin,
      });
      const actor = await api.signIn("users", handle, password);
      const send = (body, admin = false) =>
        actor.request("POST", "/api/lemo/privacy" + (admin ? "/review" : ""), {
          password,
          accountId: actor.user.id,
          ...body,
        });
      return { actor, send, id: actor.user.id };
    }
    const a = await create("rightsuser"),
      b = await create("rightspeer"),
      mod = await create("rightsmod", true);
    const ok = (r) => {
      assert.equal(r.status, 200, r.label + " " + r.body?.message);
      return r.body;
    };
    const list = { action: "list" };
    assert.equal(
      (await api.request("POST", "/api/lemo/privacy", list)).status,
      401,
    );
    assert.equal((await a.send(list, true)).status, 403);
    assert.equal((await a.send({ ...list, password: "wrong" })).status, 403);
    assert.equal((await a.send({ ...list, accountId: b.id })).status, 403);
    assert.equal(
      (await mod.send({ ...list, password: "bad" }, true)).status,
      403,
    );
    const snapshot = (scope) =>
      a.send({ action: "snapshot", scope, ownerId: b.id });
    const [me] = ok(await snapshot("profile")).records;
    assert.equal(me.id, a.id);
    assert.deepEqual(
      Object.keys(me).sort(),
      [
        "bio",
        "created",
        "email",
        "gender",
        "handle",
        "id",
        "name",
        "phoneBound",
        "region",
      ].sort(),
    );
    assert.equal((await snapshot("users")).status, 400);
    await a.actor.create("owned_models", {
      legacyId: "rtest",
      ownerId: a.id,
      modelName: "仅本人",
      note: "私人标记",
      status: "display",
    });
    assert.equal(ok(await snapshot("cabinet")).records[0].note, "私人标记");
    assert.equal(
      ok(await b.send({ action: "snapshot", scope: "cabinet", ownerId: a.id }))
        .records.length,
      0,
    );
    for (const scope of [
      "collections",
      "comments",
      "interactions",
      "posts",
      "virtual",
    ])
      ok(await snapshot(scope));
    const submit = {
      kind: "delete",
      action: "submit",
      scope: "other",
      message: "申请删除不再需要的历史信息",
    };
    assert.equal((await a.send(submit)).status, 400);
    submit.confirm = "申请删除";
    const row = ok(await a.send(submit)).items[0].item;
    assert.equal((await a.send(submit)).status, 409);
    assert.equal(ok(await b.send(list)).items.length, 0);
    assert.equal(
      (await b.send({ action: "withdraw", id: row.id, revision: 0 })).status,
      404,
    );
    const review = {
      action: "reviewing",
      id: row.id,
      revision: 0,
      message: "已受理，请关注进度",
      internal: "内部核验备注",
    };
    assert.equal((await a.send(review)).status, 400);
    ok(await mod.send(review, true));
    assert.equal((await mod.send(review, true)).status, 409);
    ok(await mod.send({ ...review, action: "supplement", revision: 1 }, true));
    const answer = {
      action: "respond",
      id: row.id,
      revision: 2,
      message: "已补充内容编号 abc",
    };
    assert.equal((await b.send(answer)).status, 404);
    ok(await a.send(answer));
    const complete = {
      ...review,
      action: "completed",
      revision: 3,
      message: "已核对并完成处理",
    };
    assert.equal((await mod.send(complete, true)).status, 400);
    ok(await mod.send({ ...complete, executed: true }, true));
    const userView = ok(await a.send(list)).items[0];
    assert.equal(userView.events.length, 5);
    assert.equal(userView.events.at(-1).message, complete.message);
    assert.ok(!JSON.stringify(userView).includes("内部核验备注"));
    assert.equal(userView.events.at(-1).actor, undefined);
    const adminView = ok(await mod.send({ ...list, closed: true }, true))
      .items[0];
    assert.equal(adminView.events.at(-1).internal, review.internal);
    assert.equal(adminView.events.at(-1).actor, mod.id);
    assert.equal(
      (await a.send({ action: "withdraw", id: row.id, revision: 4 })).status,
      409,
    );
    const id = ok(await b.send({ ...submit, kind: "correct" })).items[0].item
      .id;
    ok(await b.send({ action: "withdraw", id, revision: 0 }));
    assert.equal((await mod.send({ ...review, id }, true)).status, 409);
    const own = ok(await mod.send({ ...submit, kind: "copy" })).items[0].item;
    assert.equal((await mod.send({ ...review, id: own.id }, true)).status, 403);
    const pending = ok(await b.send({ ...submit, kind: "access" })).items[0]
      .item;
    const rejected = ok(await b.send({ ...submit, kind: "export" })).items.find(
      (x) => x.item.kind === "export",
    ).item;
    ok(await mod.send({ ...review, id: rejected.id }, true));
    ok(
      await mod.send(
        { ...review, id: rejected.id, revision: 1, action: "declined" },
        true,
      ),
    );
    const insert = db.prepare(
      "insert into owned_models(id,ownerId,legacyId,modelName) values(?,?,?,?)",
    );
    for (let i = 0; i < 51; i++)
      insert.run("m" + String(i).padStart(14, "0"), b.id, "page" + i, "测试");
    const cabinet = { action: "snapshot", scope: "cabinet" };
    const first = ok(await b.send(cabinet));
    assert.equal(first.records.length, 50);
    const last = ok(await b.send({ ...cabinet, cursor: first.next }));
    assert.equal(last.records.length, 1);
    assert.equal(last.next, "");
    assert.ok(!first.records.some((r) => r.id === last.records[0].id));
    assert.equal((await b.send({ ...cabinet, cursor: "invalid" })).status, 400);
    const count = db
      .prepare("select count(*) n from lemo_privacy_events where ticket=?")
      .get(row.id);
    assert.equal(count.n, 5);
    db.exec("PRAGMA foreign_keys=ON");
    const { cleanup } = await import("../../backend/pb_hooks/_privacy.js");
    const app = {
      db: () => ({
        newQuery: (sql) => ({
          bind: ({ cutoff }) => ({
            execute: () =>
              db.prepare(sql.replace("{:cutoff}", "?")).run(cutoff),
          }),
        }),
      }),
    };
    db.prepare(
      "UPDATE lemo_privacy_requests SET updated=1 WHERE id IN (?,?)",
    ).run(row.id, pending.id);
    cleanup(app, Date.now());
    assert.equal(
      db
        .prepare("SELECT count(*) n FROM lemo_privacy_events WHERE ticket=?")
        .get(row.id).n,
      0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) n FROM lemo_privacy_requests WHERE id IN (?,?,?)",
        )
        .get(row.id, pending.id, rejected.id).n,
      2,
    );
    for (let i = 0; i < 25; i++) {
      const res = await a.send({ ...list, password: "" });
      if (res.status === 429) return;
      assert.equal(res.status, 403);
    }
    assert.fail("身份核验缺少限流");
  },
);
