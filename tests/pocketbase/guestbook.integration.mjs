import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { startPocketBase } from "./instance.mjs";

test("藏品留言按实际行隔离，支持回复通知、点赞、柜主管理和级联删除", async t => {
  const { api, superuser } = await startPocketBase(t);
  async function account(handle) {
    const password = randomBytes(18).toString("hex");
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, verified: true });
    return api.signIn("users", handle, password);
  }
  const a = await account("book_owner"), b = await account("book_friend"), other = await account("book_other");
  const model = (actor, legacyId) => actor.create("owned_models", { isPublic: true,
    ownerId: actor.user.id, legacyId, modelName: "同一款", status: "display",
    addedAt: new Date().toISOString(), cover: { gradient: ["#123456", "#234567"] },
  });
  const first = await model(a, "om_one"), second = await model(other, "om_two");
  const message = (actor, target, parentId = "") => ({
    authorId: actor.user.id, authorName: actor.user.name, legacyId: randomBytes(10).toString("hex"),
    postId: target.id, targetType: "owned", text: "做得真好", parentId, time: new Date().toISOString(),
  });
  const root = await b.create("comments", message(b, first));
  assert.equal((await api.get("comments", root.id)).text, "做得真好");
  assert.equal((await a.list("notifications", 'targetType="owned" && postId="' + first.id + '"')).length, 1);
  assert.notEqual((await a.tryCreate("comments", message(a, second, root.legacyId))).status, 200);
  const reply = await a.create("comments", message(a, first, root.legacyId));
  assert.equal((await b.list("notifications", 'targetType="owned"')).length, 1);
  const like = await a.create("comment_reactions", { ownerId: a.user.id, commentId: root.legacyId, postId: first.id, emoji: "" });
  assert.equal((await api.get("comment_reactions", like.id)).commentId, root.legacyId);
  const engagement = await a.request("GET", "/api/lemo/comment-engagement?postId=" + first.id);
  assert.equal(engagement.body.counts[root.legacyId].likes, 1);
  assert.equal(engagement.body.mine[root.legacyId].liked, true);
  const reaction = emoji => ({ ownerId:a.user.id, commentId:root.legacyId, postId:first.id, emoji });
  const token = "[小乐·太帅了]";
  const sticker = await a.create("comment_reactions", reaction(token));
  const readReactions = async () => (await a.request("GET", "/api/lemo/comment-engagement?postId=" + first.id)).body;
  const selected = await readReactions();
  assert.equal(selected.counts[root.legacyId].reactions[token], 1);
  assert.ok(selected.mine[root.legacyId].reactions.includes(token));
  assert.equal((await a.request("POST", "/api/collections/comment_reactions/records", reaction("[小乐·不存在]"))).status, 400);
  await a.remove("comment_reactions", sticker.id);
  assert.equal((await readReactions()).counts[root.legacyId].reactions?.[token], undefined);
  await a.update("owned_models", first.id, { isPublic: false });
  assert.equal((await b.tryGet("comments", root.id)).status, 404);
  assert.equal((await api.tryGet("comment_reactions", like.id)).status, 404);
  assert.notEqual((await b.tryCreate("comments", message(b, first))).status, 200);
  const hidden = await b.request("GET", "/api/lemo/comment-engagement?postId=" + first.id);
  assert.equal(hidden.body.counts[root.legacyId], undefined);
  await a.update("owned_models", first.id, { isPublic: true });
  assert.equal((await api.list("comments", 'targetType="owned" && postId="' + second.id + '"')).length, 0);
  assert.notEqual((await other.tryRemove("comments", root.id)).status, 204);
  assert.notEqual((await other.tryUpdate("owned_models", first.id, { commentsClosed: true })).status, 200);
  await a.update("owned_models", first.id, { commentsClosed: true });
  assert.notEqual((await b.tryCreate("comments", message(b, first))).status, 200);
  await a.remove("comments", root.id);
  assert.equal((await api.tryGet("comments", reply.id)).status, 404);
  await a.update("owned_models", first.id, { commentsClosed: false });
  const note = await b.create("comments", message(b, first));
  await a.remove("owned_models", first.id);
  assert.equal((await api.tryGet("comments", note.id)).status, 404);
});
