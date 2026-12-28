import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import PocketBase from "pocketbase";
import { startPocketBase } from "./instance.mjs";

test("国内版保留广场与私人操作，论坛、评论和私信不能借旧入口写入", { timeout: 180_000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api, superuser, dataDir, baseUrl } = await startPocketBase(t, {
    LEMO_EDITION: "cn", LEMO_COPYRIGHT_REQUIRED: "1", LEMO_PUSH_SECRET: "",
  });
  db = new DatabaseSync(join(dataDir, "data.db"));
  const password = randomBytes(18).toString("hex");
  async function login(handle, isAdmin) {
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return api.signIn("users", handle, password);
  }
  const user = await login("cn_author", false);
  const admin = await login("cn_admin", true);
  const authorId = user.user.id;
  const rightsPayload = JSON.stringify({ origin: "own", source: "", version: 1, agree: true, grant: "view" });
  const post = {
    legacyId: "cn_work", board: "广场", title: "模型展示", kind: "text",
    authorId, status: "published", rightsPayload,
  };
  const forbidden = (response) => {
    assert.equal(response.status, 403, response.label + " " + JSON.stringify(response.body));
    assert.match(response.body.message, /国内版/);
  };
  const work = await user.create("posts", post);
  assert.equal((await api.get("posts", work.id)).title, post.title);
  const forum = { ...post, board: "制作交流", legacyId: "cn_forum" };
  forbidden(await user.tryCreate("posts", forum));
  forbidden(await admin.tryCreate("posts", { ...forum, authorId: admin.user.id }));
  forbidden(await user.tryCreate("posts", { ...forum, board: "" }));
  forbidden(await user.tryUpdate("posts", work.id, { board: "求助问答" }));
  const draft = await user.create("posts", { ...forum, status: "draft" });
  assert.equal((await user.update("posts", draft.id, { title: "保存草稿" })).status, "draft");
  forbidden(await user.tryUpdate("posts", draft.id, { status: "pending" }));
  const submitted = await user.update("posts", draft.id, { board: "广场", status: "pending", rightsPayload });
  assert.equal(submitted.status, "pending");
  const decide = (kind, id, updated) => admin.request("POST", "/api/lemo/patrol", {
    action: "approve", checked: true, note: "已核实测试内容", kind, id, updated,
  });
  assert.equal((await decide("posts", draft.id, submitted.updated)).status, 200);

  // 仅在当前隔离库中模拟切站前已存在的数据，不为测试提供线上绕过入口。
  db.prepare("UPDATE posts SET board='制作交流', status='pending' WHERE id=?").run(draft.id);
  const waiting = await admin.get("posts", draft.id);
  forbidden(await decide("posts", draft.id, waiting.updated));
  db.prepare("UPDATE posts SET status='published' WHERE id=?").run(draft.id);
  forbidden(await user.tryUpdate("posts", draft.id, { title: "编辑重发", status: "draft" }));
  forbidden(await user.tryUpdate("posts", draft.id, { board: "广场", rightsPayload }));
  const commentId = randomBytes(8).toString("hex").slice(0, 15);
  db.prepare("INSERT INTO comments(id,legacyId,targetType,postRecord,postId,authorId,text) VALUES(?,?,'post',?,?,?,?)")
    .run(commentId, "old_note", work.id, work.legacyId, authorId, "旧评论");
  assert.equal((await api.get("comments", commentId)).text, "旧评论");
  for (const targetType of ["post", "mod_part", "kit", "owned"]) {
    forbidden(await user.tryCreate("comments", { targetType, postId: work.legacyId, authorId, text: "新留言" }));
  }
  forbidden(await user.tryUpdate("comments", commentId, { text: "改写旧评论" }));
  db.prepare("UPDATE comments SET reviewKey='new_edition' WHERE id=?").run(commentId);
  forbidden(await decide("comments", commentId, "new_edition"));
  await user.remove("comments", commentId);

  const message = { senderId: authorId, recipientId: admin.user.id, text: "私信样例" };
  forbidden(await user.tryCreate("private_messages", message));
  forbidden(await user.request("POST", "/api/lemo/messages/send", message));
  const messageId = randomBytes(8).toString("hex").slice(0, 15);
  db.prepare("INSERT INTO private_messages(id,senderId,recipientId,text) VALUES(?,?,?,?)")
    .run(messageId, authorId, admin.user.id, "切站前私信");
  forbidden(await admin.request("GET", "/api/lemo/messages/conversations"));
  forbidden(await admin.request("POST", "/api/lemo/messages/read", { peerId: authorId }));
  forbidden(await user.request("GET", "/api/collections/private_messages/records"));
  forbidden(await admin.tryGet("private_messages", messageId));

  const sdk = new PocketBase(baseUrl);
  sdk.authStore.save(user.token, user.user);
  const events = [], posts = [];
  const { body: collection } = await superuser.request("GET", "/api/collections/private_messages");
  try {
    await sdk.realtime.subscribe("posts/*", e => posts.push(e.record.id));
    await sdk.realtime.subscribe("private_messages/*", e => events.push(e.record.id));
    await sdk.realtime.subscribe(collection.id + "/" + messageId, e => events.push(e.record.id));
    assert.equal((await user.request("POST", "/api/lemo/messages/hide", { messageId })).status, 200);
    // 在私信隐藏之后再写入仍可见的作品。收到作品事件说明共用的连接保持正常。
    const next = await user.create("posts", { ...post, legacyId: "cn_second", title: "作品继续可用" });
    const deadline = Date.now() + 6000;
    while (!posts.includes(next.id) && Date.now() < deadline) await delay(30);
    assert.ok(posts.includes(next.id), "过滤私信不能误伤同连接的其他订阅");
    assert.deepEqual(events, [], "私信记录不经实时通道发送");
  } finally {
    await sdk.realtime.unsubscribe();
  }
});
