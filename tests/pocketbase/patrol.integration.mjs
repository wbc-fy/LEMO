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
  assert.equal(initial.ai.mode, "off");
  assert.equal(initial.ai.reserved, 0);
  assert.equal(initial.ai.remaining, 250000);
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
    400,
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
  assert.equal((await user.tryCreate("owned_albums", album)).status, 400);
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
  const link = await user.create("mod_part_kits", { partId: draft.id, kitId: "testkit" });
  assert.equal((await user.get("mod_part_kits", link.id)).kitId, "testkit");
  assert.equal((await guest.tryGet("mod_part_kits", link.id)).status, 404);
  const part = await user.update("mod_parts", draft.id, { status: "published" });
  assert.equal(part.status, "pending");
  const approve = { ...decision, kind: "mod_parts", id: part.id, updated: part.updated };
  assert.equal((await run(approve)).status, 400);
  ok(await run({ ...approve, attachmentChecked: true }));
  assert.equal((await guest.get("mod_parts", part.id)).status, "published");
  assert.equal((await guest.get("mod_part_kits", link.id)).kitId, "testkit");
  const inspection = {
    action: "inspect", confirmed: true, accountId: admin.user.id, outcome: "clear",
    day: new Date(Date.now() + 28800000).toISOString().slice(0, 10),
  };
  ok(await run({ ...inspection, scope: "作品和帖子", count: 2, note, actor: "伪造" }));
  const history=ok(await run());
  assert.equal(history.items[0].actor, admin.user.id);
  assert.equal(history.items[1].action, "approve");
  const waiting = await admin.get("posts", visible.id);
  ok(await run({ ...decision, id: visible.id, updated: waiting.updated, action: "return" }));
  assert.equal((await user.get("posts", visible.id)).status, "draft");
  assert.equal((await guest.tryGet("posts", visible.id)).status, 404);
  for (let i = 0; i < 5; i++) ok(await run({ ...inspection, scope: "帖子", count: 0, note }));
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
  const nightLink = await user.create("mod_part_kits", { partId: part.id, kitId: "nightkit" });
  assert.ok((await user.get("mod_part_kits", nightLink.id)).reviewKey);
  assert.equal((await guest.tryGet("mod_part_kits", nightLink.id)).status, 404);
  const linkReview = ok(await run({ action: "queue" })).items.find((x) => x.id === nightLink.id);
  ok(await run({ ...decision, kind: "mod_part_kits", id: nightLink.id, updated: linkReview.updated }));
  assert.equal((await guest.get("mod_part_kits", nightLink.id)).kitId, "nightkit");
  assert.equal(ok(await setup("stop", 4, { night: true })).mode, "stop");
  const privateDraft = await user.create("mod_parts", {
    authorId,
    title: "私人草稿",
    status: "draft",
    license: "online",
  });
  const heldLink = await user.create("mod_part_kits", { partId: privateDraft.id, kitId: "anotherkit" });
  assert.ok((await user.get("mod_part_kits", heldLink.id)).reviewKey);
  assert.equal((await guest.tryGet("mod_part_kits", heldLink.id)).status, 404);
  const other = await login("other_account", false);
  await other.create("mod_parts", {
    authorId: other.user.id,
    title: "另一个草稿",
    status: "draft",
    license: "online",
  });
  assert.equal((await other.tryGet("mod_part_kits", heldLink.id)).status, 404);
  assert.ok(!ok(await run({ action: "queue" })).items.some((x) => x.id === heldLink.id));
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

test("公开内容预审、收件人举报与双入口私信频控", { timeout: 120000 }, async (t) => {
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
  // 即使关闭机审，管理员也要看到旧版曾占用的额度。余额不能变成负数。
  db.prepare("INSERT INTO lemo_green_jobs(ticket,month,cents) VALUES('legacy',?,2600)").run(initial.ai.month);
  const migrated = ok(await run()).ai;
  assert.equal(migrated.mode, "off");
  assert.equal(migrated.reserved, 260000);
  assert.equal(migrated.remaining, 0);
  assert.equal(migrated.texts + migrated.images, 0);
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

  const peer = await login("otherpeer", false);
  const visible = await user.create("posts", post());
  ok(await setup("away", 0));
  const queue = async () => ok(await run({ action: "queue" })).items;
  const decide = (item, action = "approve") =>
    run({ action, kind: item.kind, id: item.id, updated: item.updated, note, checked: true });
  const comment = await user.create("comments", {
    legacyId: "pending_comment",
    authorId,
    postId: visible.legacyId,
    targetType: "post",
    text: "待审评论",
  });
  assert.ok(comment.reviewKey);
  assert.equal((await peer.tryGet("comments", comment.id)).status, 404);
  assert.equal((await guest.get("posts", visible.id)).repliesCount, 0);
  const [first] = await queue();
  assert.equal(first.kind, "comments");
  const edited = await user.update("comments", comment.id, { text: "修改待审评论", reviewKey: "" });
  assert.ok(edited.reviewKey);
  assert.equal((await decide(first)).status, 409);
  ok(await decide((await queue())[0]));
  assert.equal((await guest.get("comments", comment.id)).text, "修改待审评论");
  assert.equal((await guest.get("posts", visible.id)).repliesCount, 1);
  const reply = await peer.create("comments", {
    legacyId: "pending_reply",
    authorId: peer.user.id,
    postId: visible.legacyId,
    targetType: "post",
    text: "待审回复",
    parentId: comment.legacyId,
  });
  ok(await decide((await queue())[0], "return"));
  assert.equal((await guest.tryGet("comments", reply.id)).status, 404);
  await peer.remove("comments", reply.id);
  assert.equal((await guest.get("posts", visible.id)).repliesCount, 1);
  const name = "审核昵称";
  const saved = await user.update("users", authorId, { name, bio: "待审介绍" });
  assert.notEqual(saved.name, name);
  assert.notEqual((await guest.get("users", authorId)).name, name);
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const img = new FormData();
  img.set("avatar", new Blob([bytes], { type: "image/png" }), "face.png");
  await user.update("users", authorId, img);
  const [profile] = await queue();
  assert.equal(profile.data.name, name);
  assert.equal(profile.files.length, 1);
  const url = baseUrl + "/api/files/users/" + authorId + "/" + profile.files[0];
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(url, { headers: { Authorization: admin.token } })).status, 200);
  ok(await decide(profile));
  const active = await guest.get("users", authorId);
  assert.equal(active.name, name);
  assert.ok(active.avatar);
  const item = await user.create("owned_models", { isPublic: true,
    ownerId: authorId,
    legacyId: "public_hold",
    modelName: "模型",
    note: "私密笔记",
    status: "done",
    addedAt: new Date().toISOString(),
    cover: { gradient: ["#112233", "#223344"] },
  });
  assert.equal((await guest.tryGet("owned_models", item.id)).status, 404);
  const [model] = await queue();
  assert.ok(!JSON.stringify(model).includes("私密笔记"));
  await user.update("owned_models", item.id, { note: "私人更改" });
  ok(await decide(model));
  assert.equal((await guest.get("owned_models", item.id)).note, undefined);
  const collection = await user.create("collection_sets", {
    legacyId: "pubtest",
    ownerId: authorId,
    title: "公开合集",
    updatedAt: new Date().toISOString(),
    isPublic: true,
  });
  assert.equal((await guest.tryGet("collection_sets", collection.id)).status, 404);
  ok(await decide((await queue())[0]));
  assert.equal((await guest.get("collection_sets", collection.id)).title, "公开合集");
  const album = new FormData();
  album.set("title", "公开相册");
  album.set("ownerId", authorId);
  album.set("model", item.id);
  album.set("published", "true");
  album.append("photo", new Blob([bytes], { type: "image/png" }), "sample.png");
  const posted = await user.create("owned_albums", album);
  assert.equal((await guest.tryGet("owned_albums", posted.id)).status, 404);
  const previewUrl = baseUrl + "/api/lemo/patrol/album/" + posted.id + "/" + posted.photo[0];
  assert.equal((await fetch(previewUrl, { headers: { Authorization: admin.token } })).status, 200);
  assert.equal((await fetch(previewUrl, { headers: { Authorization: user.token } })).status, 403);
  ok(await decide((await queue())[0]));
  assert.equal((await guest.get("owned_albums", posted.id)).title, "公开相册");
  // 离线补传和在线追加均走同一个更新入口，旧版的批准不覆盖新照片。
  const extra = new FormData();
  extra.append("photo", new Blob([bytes], { type: "image/png" }), "aoffline_0.png");
  const appended = await user.update("owned_albums", posted.id, extra);
  assert.equal(appended.photo.length, 2);
  assert.equal((await guest.tryGet("owned_albums", posted.id)).status, 404);
  ok(await decide((await queue())[0]));
  assert.equal((await guest.get("owned_albums", posted.id)).photo.length, 2);
  album.set("published", "false");
  const privateAlbum = await user.create("owned_albums", album);
  assert.equal((await user.update("owned_albums", privateAlbum.id, extra)).photo.length, 2);
  assert.equal((await guest.tryGet("owned_albums", privateAlbum.id)).status, 404);
  assert.equal((await queue()).length, 0);
  const journal = (version, secretNote) =>
    user.request("PUT", "/api/lemo/cabinet/journal", {
      owner: authorId,
      version,
      payload: JSON.stringify({
        boxes: {},
        plans: {},
        goals: {},
        favorites: [],
        tags: {},
        art: {},
        albums: [],
        following: [],
        virtual: [],
        stories: {
          private_hold: { text: "私藏标记", images: [], public: true },
          public_hold: { text: "公开故事", images: [], public: true },
          hidden: { text: secretNote, images: [], public: false },
        },
      }),
    });
  const showcase = async () =>
    ok(await guest.request("GET", "/api/lemo/cabinet/showcase?owner=" + authorId)).view;
  ok(await journal(0, "柜主日记"));
  assert.equal(await showcase(), null);
  const [story] = await queue();
  assert.equal(story.kind, "cabinet_journals");
  assert.ok(!JSON.stringify(story).includes("柜主日记"));
  assert.ok(!JSON.stringify(story).includes("私藏标记"));
  ok(await journal(1, "修改日记"));
  ok(await decide(story));
  assert.equal((await showcase()).stories.public_hold.text, "公开故事");
  const shop = await user.create("shops", {
    ownerId: authorId,
    platform: "other",
    url: "https://example.invalid/shop",
    label: "店铺",
  });
  assert.equal((await guest.tryGet("shops", shop.id)).status, 404);
  ok(await decide((await queue())[0]));
  assert.equal((await guest.get("shops", shop.id)).needsReview, false);
  const recipientId = peer.user.id;
  const dm = await user.create("private_messages", { senderId: authorId, recipientId, text: "私信一" });
  const send = (text) => user.request("POST", "/api/lemo/messages/send", { recipientId, text });
  ok(await send("私信二"));
  ok(await send("私信三"));
  assert.equal((await send("私信四")).status, 429);
  const check = () => admin.request("GET", "/api/lemo/admin/message-context?messageId=" + dm.id);
  assert.equal((await check()).status, 404);
  const report = (who) =>
    who.tryCreate("reports", {
      reporterId: who.user.id,
      targetKind: "message",
      targetId: dm.id,
      postId: dm.id,
      reason: "ad",
    });
  assert.ok((await report(user)).status >= 400);
  const ticket = ok(await report(peer));
  assert.equal(ok(await check()).context.length, 1);
  await admin.update("reports", ticket.id, {
    status: "resolved",
    resultNote: "已核实",
    handleNote: "按规定核实",
  });
  assert.equal((await check()).status, 404);
  assert.equal((await queue()).length, 0);
});
