/**
 * R-12 复审真实 PocketBase 回归：业务限流改用独立原子计数表 rate_counters。
 *
 * 每个用例都在独立的 PB 实例（独立端口 / 独立 pb_data）里跑，不触碰任何真实数据。
 * 断言的是「第 N+1 条被 429」「40 并发恰好等于上限」「删除业务行不能重置额度」，
 * 而不是「界面看到提示」。
 *
 * 缺陷背景（旧实现）：按 comments/private_messages/follows/reports **业务记录**计数，
 * 删记录即归零 ⇒ 删了再发可无限绕过；目标级举报「同一目标 24h 第 21 条」还会误伤
 * 第 21 个**新**举报人。
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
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
  /* 固定窗口不缩放（生产语义）；窗口恢复用例单独起一个显式缩放的实例 */
  LEMO_LIMIT_WINDOW_SCALE: "",
};

// PB 按 UTC 整分、整点或整日划分固定窗口。准备账号后再看剩余时间。
// 只在第一条请求之前等待，绝不重发或忽略已经返回的结果。
function windowWaitMs(seconds, now) {
  const length = seconds * 1000;
  const left = length - now % length;
  return left < 12_000 ? left + 100 : 0;
}

async function startInWindow(seconds) {
  const wait = windowWaitMs(seconds, Date.now());
  if (wait) await delay(wait);
}

test("固定窗口用例只在当前窗口剩余时间不足时等待", () => {
  for (const seconds of [60, 3600, 86400]) {
    const boundary = seconds * 1000 * 100;
    assert.equal(windowWaitMs(seconds, boundary - 12_000), 0);
    assert.equal(windowWaitMs(seconds, boundary - 150), 250);
    assert.equal(windowWaitMs(seconds, boundary), 0);
  }
});

function helpers(baseUrl, superuser) {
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

  /** 建一个已发布帖子（comments 的目标按 legacyId 解析） */
  async function post(prefix) {
    const legacyId = `${prefix}_${stamp}`;
    const author = await user(`${prefix}author`);
    await superuser.create("posts", {
      legacyId, authorId: author.id, title: "限流目标帖", kind: "text", status: "published",
    });
    return { legacyId, author };
  }

  return { stamp, user, client, post };
}

test("真实 PocketBase 的业务限流（R-12 复审：独立原子计数表）", { timeout: 420_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, PRODUCTION_DEFAULTS);
  const h = helpers(baseUrl, superuser);

  await t.test("评论：账号 1 分钟第 11 条 → 429，且第 10 条仍成功", async () => {
    const { legacyId } = await h.post("limitcomment");
    const actor = await h.user("limiter");
    const c = h.client(actor);
    const send = () => c.call("POST", "/api/collections/comments/records", {
      postId: legacyId, text: "限流测试评论", authorId: actor.id,
    });
    const statuses = [];
    await startInWindow(60);
    for (let i = 0; i < 11; i += 1) statuses.push((await send()).status);
    assert.deepEqual(statuses.slice(0, 10), new Array(10).fill(200), JSON.stringify(statuses));
    assert.equal(statuses[10], 429, `第 11 条应被拒绝，实际 ${JSON.stringify(statuses)}`);
  });

  await t.test("评论：40 并发同一账号，成功数恰好 = 上限 10（不能多也不能少）", async () => {
    const { legacyId } = await h.post("limitconcurrent");
    const actor = await h.user("limitconcurrent");
    const c = h.client(actor);
    await startInWindow(60);
    const statuses = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        c.call("POST", "/api/collections/comments/records", {
          postId: legacyId, text: `并发评论 ${i}`, authorId: actor.id,
        }).then((r) => r.status),
      ),
    );
    const ok = statuses.filter((s) => s === 200).length;
    const rejected = statuses.filter((s) => s === 429).length;
    assert.equal(ok, 10, `并发成功数应恰好 10，实际 200=${ok} 429=${rejected}：${JSON.stringify(statuses)}`);
    assert.equal(rejected, 30, `其余 30 条应 429，实际 ${JSON.stringify(statuses.sort())}`);
    assert.equal(statuses.filter((s) => s !== 200 && s !== 429).length, 0, `不应出现 5xx：${JSON.stringify(statuses)}`);
  });

  await t.test("评论：A 打满后 B 仍能发（多账号互不影响）", async () => {
    const { legacyId } = await h.post("limitmulti");
    const a = await h.user("limitmultia");
    const b = await h.user("limitmultib");
    const ca = h.client(a);
    const sendA = () => ca.call("POST", "/api/collections/comments/records", {
      postId: legacyId, text: "A 的评论", authorId: a.id,
    });
    await startInWindow(60);
    for (let i = 0; i < 10; i += 1) assert.equal((await sendA()).status, 200);
    assert.equal((await sendA()).status, 429, "A 第 11 条应 429");
    const cb = h.client(b);
    const res = await cb.call("POST", "/api/collections/comments/records", {
      postId: legacyId, text: "B 的评论", authorId: b.id,
    });
    assert.equal(res.status, 200, `B 不受 A 影响，实际 ${res.status} ${JSON.stringify(res.body)}`);
    for (const [actor, expected] of [[a, 10], [b, 1]]) {
      const rows = await superuser.list("rate_counters", `bucket="comment:user:${actor.id}"`);
      assert.deepEqual(rows.map(row => row.count), [expected], "每个账号应仅消耗自己在当前窗口的额度");
    }
  });

  await t.test("评论：把已成功的评论全部删除后再次尝试 → 仍 429（计数不依赖业务行）", async () => {
    const { legacyId } = await h.post("limitdelete");
    const actor = await h.user("limitdelete");
    const c = h.client(actor);
    const created = [];
    const send = () => c.call("POST", "/api/collections/comments/records", {
      postId: legacyId, text: "待删除评论", authorId: actor.id,
    });
    await startInWindow(60);
    for (let i = 0; i < 10; i += 1) {
      const res = await send();
      assert.equal(res.status, 200, JSON.stringify(res.body));
      created.push(res.body.id);
    }
    assert.equal((await send()).status, 429, "第 11 条应 429");
    /* 管理员删掉这 10 条业务行：旧实现 count 归零 → 可以再发 10 条 */
    for (const id of created) await superuser.remove("comments", id);
    const remaining = await superuser.list("comments", `postId = "${legacyId}"`);
    assert.equal(remaining.length, 0, "业务行应已全部删除");
    const after = await send();
    assert.equal(after.status, 429, `删除业务行后仍应 429，实际 ${after.status} ${JSON.stringify(after.body)}`);
  });

  await t.test("私信：已有往来时发送方 1 分钟第 21 条 → 429", async () => {
    const peer = await h.user("limitpeer");
    const actor = await h.user("limitdm");
    assert.equal((await h.client(peer).call("POST", "/api/collections/private_messages/records", {
      senderId: peer.id, recipientId: actor.id, text: "你好",
    })).status, 200);
    const c = h.client(actor);
    const send = () => c.call("POST", "/api/collections/private_messages/records", {
      senderId: actor.id, recipientId: peer.id, text: "限流测试私信",
    });
    const statuses = [];
    await startInWindow(60);
    for (let i = 0; i < 21; i += 1) statuses.push((await send()).status);
    assert.deepEqual(statuses.slice(0, 20), new Array(20).fill(200), JSON.stringify(statuses));
    assert.equal(statuses[20], 429, `第 21 条应被拒绝，实际 ${JSON.stringify(statuses)}`);
  });

  await t.test("关注：账号 1 小时第 31 个 → 429", async () => {
    const actor = await h.user("limitfollow");
    const targets = [];
    for (let i = 0; i < 31; i += 1) targets.push(await h.user("followtarget"));
    const c = h.client(actor);
    const statuses = [];
    let lastBody = null;
    await startInWindow(3600);
    for (const target of targets) {
      const res = await c.call("POST", "/api/collections/follows/records", {
        ownerId: actor.id, targetId: target.id,
      });
      statuses.push(res.status);
      lastBody = res.body;
    }
    assert.equal(statuses[30], 429, `第 31 个关注应被拒绝，实际 ${JSON.stringify(statuses)} body=${JSON.stringify(lastBody)}`);
  });

  await t.test("举报：账号 24h 第 11 条 → 429（删举报行不能重置）", async () => {
    const actor = await h.user("limitreport");
    const c = h.client(actor);
    const send = (i) => c.call("POST", "/api/collections/reports/records", {
      reporterId: actor.id, targetKind: "post", targetId: `target_${i}_${h.stamp}`,
      postId: `limit_post_${h.stamp}`, reason: "ad", status: "pending",
    });
    const created = [];
    const statuses = [];
    await startInWindow(86400);
    for (let i = 0; i < 11; i += 1) {
      const res = await send(i);
      statuses.push(res.status);
      if (res.status === 200) created.push(res.body.id);
    }
    assert.equal(statuses[10], 429, `第 11 条举报应被拒绝，实际 ${JSON.stringify(statuses)}`);
    /* 处置删行（审计行只有超管能删）：旧实现账号计数归零 */
    for (const id of created) await superuser.remove("reports", id);
    const after = await send(99);
    assert.equal(after.status, 429, `删举报行后仍应 429，实际 ${after.status}`);
  });

  await t.test("举报：同人同目标重复提交不计额度，账号 10/日按首次举报算", async () => {
    const actor = await h.user("limitdedupe");
    const c = h.client(actor);
    const target = `dedupe_${h.stamp}`;
    const send = (targetId) => c.call("POST", "/api/collections/reports/records", {
      reporterId: actor.id, targetKind: "post", targetId,
      postId: `limit_post_${h.stamp}`, reason: "ad", status: "pending",
    });
    await startInWindow(86400);
    const first = await send(target);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    /* 重复提交：唯一索引 400（幂等），且不消耗当天额度 */
    const duplicate = await send(target);
    assert.equal(duplicate.status, 400, `重复举报应 400，实际 ${duplicate.status} ${JSON.stringify(duplicate.body)}`);
    /* 再报 9 个不同目标（总首次举报数 = 10，未超限都应成功） */
    for (let i = 0; i < 9; i += 1) {
      const res = await send(`dedupe_extra_${i}_${h.stamp}`);
      assert.equal(res.status, 200, `第 ${i + 2} 次首次举报应成功，实际 ${res.status} ${JSON.stringify(res.body)}`);
    }
    /* 第 11 次首次举报才 429 */
    const overflow = await send(`dedupe_overflow_${h.stamp}`);
    assert.equal(overflow.status, 429, `第 11 次首次举报应 429，实际 ${overflow.status} ${JSON.stringify(overflow.body)}`);
  });

  await t.test("举报：21 个不同举报人同报一个目标，第 21 个仍成功（目标级不再误伤新举报人）", async () => {
    const targetId = `hot_${h.stamp}`;
    const statuses = [];
    for (let i = 0; i < 21; i += 1) {
      const reporter = await h.user("hotreporter");
      const c = h.client(reporter);
      const res = await c.call("POST", "/api/collections/reports/records", {
        reporterId: reporter.id, targetKind: "post", targetId,
        postId: `limit_post_${h.stamp}`, reason: "ad", status: "pending",
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, new Array(21).fill(200), `21 个不同举报人都应成功，实际 ${JSON.stringify(statuses)}`);
    assert.equal(statuses[20], 200, "第 21 个不同举报人必须成功（旧实现会 429）");
  });
});

test("真实 PocketBase 的固定窗口恢复（显式 LEMO_LIMIT_WINDOW_SCALE）", { timeout: 240_000 }, async (t) => {
  /* 窗口等比缩小 30 倍：评论账号窗口 60s → 2s（生产不设该 env，语义不变） */
  const { baseUrl, superuser } = await startPocketBase(t, {
    ...PRODUCTION_DEFAULTS,
    LEMO_LIMIT_WINDOW_SCALE: "30",
  });
  const h = helpers(baseUrl, superuser);
  const { legacyId } = await h.post("limitwindow");
  const actor = await h.user("limitwindow");
  const c = h.client(actor);
  const send = () => c.call("POST", "/api/collections/comments/records", {
    postId: legacyId, text: "窗口恢复测试", authorId: actor.id,
  });

  /* 12 并发一批：同一 2 秒窗口内前 10 条成功、其余 429（原子计数保证不多不少）。
     若恰好跨窗口，最多重试几批，直到观察到 429。 */
  let saw429 = false;
  const all = [];
  for (let round = 0; round < 4 && !saw429; round += 1) {
    const batch = await Promise.all(Array.from({ length: 12 }, () => send().then((r) => r.status)));
    all.push(...batch);
    saw429 = batch.includes(429);
  }
  assert.ok(saw429, `2 秒窗口内应出现 429，实际 ${JSON.stringify(all)}`);

  /* 等过窗口边界（2.5s > 2s 窗口）：计数从 0 重新开始，必须放行 */
  await delay(2500);
  const recovered = await send();
  assert.equal(recovered.status, 200, `窗口切换后应恢复，实际 ${recovered.status} ${JSON.stringify(recovered.body)}`);
});
