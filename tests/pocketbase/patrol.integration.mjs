import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import patrol from "../../backend/pb_hooks/_patrol.js";
import { startPocketBase } from "./instance.mjs";

test("值守切换、审核与私人操作隔离", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api: guest, superuser, baseUrl, dataDir } = await startPocketBase(t);
  db = new DatabaseSync(join(dataDir, "data.db"));
  async function login(handle, isAdmin) {
    const password = randomBytes(18).toString("hex");
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return guest.signIn("users", handle, password);
  }
  const user = await login("safety_user", false);
  const admin = await login("safety_mod", true);

  const path = "/api/lemo/patrol";
  const run = (body = {}, actor = admin) => actor.request("POST", path, body);
  const ok = (res) => {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  assert.equal((await run({}, guest)).status, 401);
  assert.equal((await run({}, user)).status, 403);
  const initial = ok(await run());
  assert.equal(initial.mode, "normal");
  const note = "检查结果符合要求";
  const setup = (mode, revision, extra = {}) =>
    run({
      action: "configure",
      settings: { ...initial.settings, mode, ...extra },
      revision,
      note,
      confirmed: true,
    });
  const authorId = user.user.id;
  let seq = 0;
  const post = (status = "published") => ({
    legacyId: "patrol_" + ++seq,
    authorId,
    title: "巡查测试",
    kind: "text",
    status,
  });
  const visible = await user.create("posts", post());
  assert.equal(visible.status, "published");
  assert.equal(ok(await setup("away", 0)).mode, "away");
  assert.equal((await setup("normal", 0)).status, 409);
  const pending = await user.create("posts", post());
  assert.equal(pending.status, "pending");
  assert.equal((await guest.tryGet("posts", pending.id)).status, 404);
  assert.equal((await user.update("posts", pending.id, { status: "published" })).status, "pending");
  assert.ok((await admin.tryUpdate("posts", pending.id, { status: "published" })).status >= 400);
  const decision = {
    action: "approve",
    id: pending.id,
    kind: "posts",
    checked: true,
    note,
    updated: pending.updated,
  };
  const form = new FormData();
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  form.append("photo", new Blob([bytes], { type: "image/png" }), "sample.png");
  const changed = await user.update("posts", pending.id, form);
  const url = baseUrl + "/api/files/posts/" + pending.id + "/" + changed.photo[0];
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(url + "?thumb=640x0")).status, 404);
  assert.equal((await fetch(url, { headers: { Authorization: user.token } })).status, 200);
  const preview = await fetch(url, { headers: { Authorization: admin.token } });
  assert.match(preview.headers.get("cache-control"), /no-store/);
  assert.equal(preview.status, 200);
  assert.equal((await run(decision)).status, 409);
  decision.updated = changed.updated;
  assert.equal((await run({ ...decision, checked: false })).status, 400);
  assert.equal(ok(await setup("stop", 1)).mode, "stop");
  assert.equal((await run(decision)).status, 403);
  assert.equal((await user.tryCreate("posts", post())).status, 403);
  assert.equal((await user.create("posts", post("draft"))).status, "draft");
  assert.equal(
    (
      await user.tryCreate("comments", {
        legacyId: "test_reply",
        authorId,
        postId: visible.legacyId,
        targetType: "post",
        text: "测试评论",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await user.tryCreate("private_messages", {
        senderId: authorId,
        recipientId: admin.user.id,
        text: "测试私信",
      })
    ).status,
    403,
  );
  const item = await user.create("owned_models", {
    ownerId: authorId,
    legacyId: "om_patrol",
    modelName: "测试",
    status: "done",
    addedAt: new Date().toISOString(),
    cover: { gradient: ["#112233", "#223344"] },
  });
  await user.update("owned_models", item.id, { note: "私人笔记" });
  await user.update("owned_models", item.id, form);
  assert.equal(
    (await user.request("PUT", "/api/lemo/cabinet/stage", { ids: ["om_patrol"], previous: [] })).status,
    403,
  );
  assert.equal(
    (await user.request("POST", "/api/lemo/messages/send", { recipientId: admin.user.id, text: "测试留言" }))
      .status,
    403,
  );
  const album = new FormData();
  album.set("title", "制作随拍");
  album.set("ownerId", authorId);
  album.set("model", item.id);
  album.set("published", "false");
  album.append("photo", new Blob([bytes], { type: "image/png" }), "private.png");
  await user.create("owned_albums", album);
  album.set("published", "true");
  assert.equal((await user.tryCreate("owned_albums", album)).status, 403);
  const fav = await user.create("user_interactions", {
    ownerId: authorId,
    postId: visible.legacyId,
    kind: "fav",
  });
  await user.remove("user_interactions", fav.id);
  assert.equal(
    (await user.tryCreate("user_interactions", { ownerId: authorId, postId: visible.legacyId, kind: "like" }))
      .status,
    403,
  );
  const set = await user.create("collection_sets", {
    legacyId: "private_set",
    ownerId: authorId,
    title: "私人收藏",
    updatedAt: new Date().toISOString(),
    isPublic: false,
  });
  assert.equal((await user.tryUpdate("collection_sets", set.id, { isPublic: true })).status, 403);
  await user.update("collection_sets", set.id, { title: "编辑收藏" });
  const detail = "请核实这条测试内容的问题";
  const { ticket } = ok(await guest.request("POST", "/api/lemo/safety", { kind: "report", detail }));
  assert.ok(ticket);
  const review = (body) => admin.request("POST", "/api/lemo/safety/review", body);
  const { item: issue } = ok(await review({})).items[0];
  ok(await review({ id: issue.id, note, reply: "收到并处理", decision: "reviewing", revision: 0 }));
  ok(await review({ id: issue.id, note, reply: "核实后已移除", decision: "removed", revision: 1 }));
  ok(await guest.request("POST", "/api/lemo/safety", { ticket, appeal: detail }));
  assert.equal(ok(await setup("normal", 2, { media: true })).mode, "normal");
  assert.equal((await user.create("posts", post())).status, "published");
  assert.equal((await user.create("posts", { ...post(), hasImages: true })).status, "pending");
  assert.equal((await user.update("posts", visible.id, form)).status, "pending");
  db.exec("CREATE TRIGGER fail_log BEFORE INSERT ON lemo_patrol_log BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.ok((await run(decision)).status >= 400);
  assert.equal((await user.get("posts", pending.id)).status, "pending");
  db.exec("DROP TRIGGER fail_log");
  ok(await run(decision));
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await run(decision)).status, 409);
  const draft = await superuser.create("mod_parts", {
    authorId,
    title: "作品测试",
    glbKey: "mod-parts/" + authorId + "/sample.glb",
    status: "draft",
    license: "online",
  });
  const part = await user.update("mod_parts", draft.id, { status: "published" });
  assert.equal(part.status, "pending");
  const approve = { ...decision, kind: "mod_parts", id: part.id, updated: part.updated };
  assert.equal((await run(approve)).status, 400);
  ok(await run({ ...approve, attachmentChecked: true }));
  assert.equal((await guest.get("mod_parts", part.id)).status, "published");
  const history = ok(await run({ action: "inspect", scope: "作品和帖子", count: 2, note, actor: "伪造" }));
  assert.equal(history.items[0].actor, admin.user.id);
  assert.equal(history.items[1].action, "approve");
  const waiting = await admin.get("posts", visible.id);
  ok(await run({ ...decision, id: visible.id, updated: waiting.updated, action: "return" }));
  assert.equal((await user.get("posts", visible.id)).status, "draft");
  assert.equal((await guest.tryGet("posts", visible.id)).status, 404);
  for (let i = 0; i < 5; i++) ok(await run({ action: "inspect", scope: "帖子", count: 0, note }));
  const first = ok(await run());
  assert.equal(first.items.length, 10);
  assert.equal(first.more, true);
  const older = ok(await run({ cursor: first.items.at(-1).id }));
  assert.ok(older.items.length && older.items[0].id < first.items.at(-1).id);
  const minute = (Math.floor(Date.now() / 60000) + 480) % 1440;
  assert.equal(
    ok(await setup("normal", 3, { night: true, start: (minute + 1435) % 1440, end: (minute + 5) % 1440 }))
      .mode,
    "night",
  );
  assert.equal((await user.create("posts", post())).status, "pending");
  assert.equal(ok(await setup("stop", 4, { night: true })).mode, "stop");
  assert.equal((await setup("normal", 5, { night: true, start: 0, end: 0 })).status, 400);
});

test("北京时间跨日、同日及优先级", () => {
  const options = { mode: "normal", night: true, start: 1380, end: 420 };
  const at = (time, s = {}) =>
    patrol.effective({ ...options, ...s }, Date.parse("2026-01-01T" + time + ":00+08:00"));
  assert.equal(at("22:59"), "normal");
  assert.equal(at("23:00"), "night");
  assert.equal(at("00:00"), "night");
  assert.equal(at("06:59"), "night");
  assert.equal(at("07:00"), "normal");
  assert.equal(at("03:00", { mode: "stop" }), "stop");
  assert.equal(at("03:00", { mode: "away" }), "away");
  assert.equal(at("03:00", { night: false }), "normal");
  assert.equal(at("12:00", { start: 720, end: 750 }), "night");
  assert.equal(at("12:30", { start: 720, end: 750 }), "normal");
});
