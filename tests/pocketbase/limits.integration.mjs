/**
 * R-12 真实 PocketBase 负向回归：账号级与目标级业务限流。
 *
 * 每个用例都在独立的 PB 实例（独立端口 / 独立 pb_data）里跑，不触碰任何真实数据。
 * 断言的是「第 N+1 条被 429 拒绝」，而不是「界面看到提示」。
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

const password = "Passw0rd!integration";

/* instance.mjs 默认放开限流阈值（供行为用例）；这里显式清空，回落到生产默认值。 */
const PRODUCTION_DEFAULTS = {
  LEMO_LIMIT_COMMENT_PER_MIN: "",
  LEMO_LIMIT_COMMENT_TARGET_PER_HOUR: "",
  LEMO_LIMIT_DM_PER_MIN: "",
  LEMO_LIMIT_DM_PEER_PER_HOUR: "",
  LEMO_LIMIT_FOLLOW_PER_HOUR: "",
  LEMO_LIMIT_FOLLOW_TARGET_PER_HOUR: "",
  LEMO_LIMIT_REPORT_PER_DAY: "",
  LEMO_LIMIT_REPORT_TARGET_PER_DAY: "",
};

test("真实 PocketBase 的业务限流", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, PRODUCTION_DEFAULTS);
  const stamp = randomBytes(4).toString("hex");
  let seq = 0;

  async function user(prefix) {
    seq += 1;
    const handle = (`${prefix}${seq}_${stamp}`).slice(0, 20);
    await superuser.create("users", {
      handle, name: handle, email: `${handle}@example.invalid`,
      password, passwordConfirm: password, verified: true,
    });
    const signIn = await fetch(`${baseUrl}/api/collections/users/auth-with-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: handle, password }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await signIn.json();
    assert.equal(signIn.status, 200, JSON.stringify(body));
    return { id: body.record.id, handle, token: body.token };
  }

  function client(actor) {
    const call = async (method, path, data) => {
      const response = await fetch(baseUrl + path, {
        method,
        headers: { Authorization: actor.token, "Content-Type": "application/json" },
        body: data === undefined ? undefined : JSON.stringify(data),
        signal: AbortSignal.timeout(20_000),
      });
      const body = response.status === 204 ? undefined : await response.json();
      return { status: response.status, body };
    };
    return { call };
  }

  await t.test("评论：账号 1 分钟第 11 条 → 429，且第 10 条仍成功", async () => {
    const post = await superuser.create("posts", {
      legacyId: `limit_post_${stamp}`, authorId: (await user("limitauthor")).id,
      title: "限流目标帖", kind: "text", status: "published",
    });
    const actor = await user("limiter");
    const c = client(actor);
    const send = () => c.call("POST", "/api/collections/comments/records", {
      postId: `limit_post_${stamp}`, text: "限流测试评论", authorId: actor.id,
    });
    const statuses = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await send()).status);
    assert.deepEqual(statuses.slice(0, 10), new Array(10).fill(200), JSON.stringify(statuses));
    assert.equal(statuses[10], 429, `第 11 条应被拒绝，实际 ${JSON.stringify(statuses)}`);
    assert.ok(post.id, "帖子创建成功");
  });

  await t.test("私信：发送方 1 分钟第 21 条 → 429", async () => {
    const peer = await user("limitpeer");
    const actor = await user("limitdm");
    const c = client(actor);
    const send = () => c.call("POST", "/api/collections/private_messages/records", {
      senderId: actor.id, recipientId: peer.id, text: "限流测试私信",
    });
    const statuses = [];
    for (let i = 0; i < 21; i += 1) statuses.push((await send()).status);
    assert.equal(statuses[20], 429, `第 21 条应被拒绝，实际 ${JSON.stringify(statuses)}`);
  });

  await t.test("关注：账号 1 小时第 31 个 → 429", async () => {
    const actor = await user("limitfollow");
    const targets = [];
    for (let i = 0; i < 31; i += 1) targets.push(await user("followtarget"));
    const c = client(actor);
    const statuses = [];
    let lastBody = null;
    for (const target of targets) {
      const res = await c.call("POST", "/api/collections/follows/records", {
        ownerId: actor.id, targetId: target.id,
      });
      statuses.push(res.status);
      lastBody = res.body;
    }
    assert.equal(statuses[30], 429, `第 31 个关注应被拒绝，实际 ${JSON.stringify(statuses)} body=${JSON.stringify(lastBody)}`);
  });

  await t.test("举报：账号 24h 第 11 条 → 429", async () => {
    const actor = await user("limitreport");
    const c = client(actor);
    const send = (i) => c.call("POST", "/api/collections/reports/records", {
      reporterId: actor.id, targetKind: "post", targetId: `target_${i}_${stamp}`,
      postId: `limit_post_${stamp}`, reason: "ad", status: "pending",
    });
    const statuses = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await send(i)).status);
    assert.equal(statuses[10], 429, `第 11 条举报应被拒绝，实际 ${JSON.stringify(statuses)}`);
  });
});
