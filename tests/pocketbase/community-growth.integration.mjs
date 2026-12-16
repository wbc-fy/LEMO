import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startPocketBase } from "./instance.mjs";

test("成长、重复提交、推送设备隔离和运营聚合", async t => {
  const { api, superuser } = await startPocketBase(t, {
    LEMO_PUSH_SECRET: randomUUID(), LEMO_LIMIT_POST_PER_10MIN: "2",
  });
  async function create(handle, isAdmin = false) {
    const password = randomUUID();
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return api.signIn("users", handle, password);
  }
  const owner = await create("growth_user");
  const peer = await create("growth_peer");
  const admin = await create("growth_ops", true);
  const ownerId = owner.user.id;
  const dashboard = "/api/lemo/admin/community";
  const growth = "/api/lemo/growth";
  assert.equal((await api.request("GET", growth)).status, 401);
  assert.equal((await owner.request("GET", dashboard)).status, 403);
  for (let i = 0; i < 3; i++) {
    const result = await owner.tryCreate("posts", {
      authorId: ownerId, legacyId: "growth_post_" + i, title: "作品" + i, kind: "text", status: "published",
    });
    assert.equal(result.status, i < 2 ? 200 : 429, JSON.stringify(result.body));
  }
  assert.equal((await owner.request("GET", growth)).body.notes, 2);
  assert.equal((await peer.request("GET", growth + "?ownerId=" + ownerId)).body.notes, 0);
  const device = "/api/lemo/push/device";
  const endpoint = "https://fcm.googleapis.com/fcm/send/" + randomUUID();
  const prefs = { endpoint, inbox: true, activity: false };
  assert.equal((await owner.request("POST", device, { ...prefs, endpoint: "https://example.org/x" })).status, 400);
  const enabled = await owner.request("POST", device, prefs);
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  assert.equal((await peer.request("POST", device, prefs)).status, 400);
  assert.deepEqual((await owner.request("POST", device, { endpoint, status: true })).body, { inbox: true, activity: false });
  assert.equal((await owner.request("GET", "/api/collections/push_devices/records")).status, 403);
  await superuser.create("notifications", { legacyId: "growth_signal", ownerId, kind: "system", time: new Date().toISOString(), text: "测试通知" });
  assert.equal((await superuser.list("push_devices", ""))[0].queued, 0);
  for (let i = 0; i < 4; i++) {
    const row = await peer.tryCreate("private_messages", { senderId: peer.user.id, recipientId: ownerId,
      text: "重复" + " ".repeat(i) + "内容拦截测试请勿重复发送" });
    assert.equal(row.status, i < 3 ? 200 : 429, JSON.stringify(row.body));
  }
  const record = (await superuser.list("push_devices", ""))[0];
  assert.ok(record.queued > 0);
  const report = await admin.request("GET", dashboard);
  assert.equal(report.status, 200, JSON.stringify(report.body));
  assert.equal(report.body.health.queued, 1);
  assert.equal(report.body.health.blocked, 2);
  assert.ok(report.body.daily.some(day => day.posts >= 2));
  assert.ok(!JSON.stringify(report.body).includes(endpoint));
  await peer.request("POST", device, { endpoint, remove: true });
  assert.equal((await superuser.list("push_devices", "")).length, 1);
  await owner.request("POST", device, { endpoint, remove: true });
  assert.equal((await superuser.list("push_devices", "")).length, 0);
  const android = "fcm:" + randomUUID() + randomUUID();
  const rotated = "fcm:" + randomUUID() + randomUUID();
  assert.equal((await owner.request("POST", device, { ...prefs, endpoint: "fcm:short" })).status, 400);
  assert.equal((await owner.request("POST", device, { ...prefs, endpoint: android })).status, 200);
  assert.equal((await peer.request("POST", device, { ...prefs, endpoint: android })).status, 400);
  assert.equal((await owner.request("POST", device, { ...prefs, endpoint: rotated, previous: android })).status, 200);
  assert.deepEqual((await superuser.list("push_devices", "")).map(d => d.endpoint), [rotated]);
  await owner.request("POST", device, prefs);
  await superuser.remove("users", ownerId);
  assert.equal((await superuser.list("push_devices", "")).length, 0);
});
