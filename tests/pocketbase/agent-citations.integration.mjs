import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import PocketBase from "pocketbase";

import { startPocketBase } from "./instance.mjs";

/**
 * R1/R2：真实 PocketBase HTTP 集成（不是 mock harness）。
 *
 * 验证：
 * - 普通用户/错误内部凭证写入的 citations 被清空；
 * - 正确内部凭证可持久化服务端引用；
 * - hidden 字段普通用户读不到，只有"本人 + 内部凭证"或超管可读；
 * - 普通用户不能读写他人消息；
 * - 钩子异常（测试故障注入）失败关闭，不静默放行。
 *
 * 每个断言都通过真实 HTTP 写入后重新 GET 读取数据库。
 */

const SECRET = randomBytes(24).toString("hex");

function citation(patch = {}) {
  return {
    marker: "S1",
    title: "伪造标题",
    section: "图片数量",
    excerpt: "单帖最多 9 张图。",
    href: "/help",
    sourceId: "docs/help/publish-note.md",
    indexVersion: "idx2.integration",
    ...patch,
  };
}

async function raw(baseUrl, method, path, token, data, headers = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(token ? { Authorization: token } : {}),
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(5_000),
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, label: `${method} ${path}` };
}

function ok(result, expected = 200) {
  assert.equal(result.status, expected, `${result.label}: ${JSON.stringify(result.body)}`);
  return result.body;
}

function rejected(result, ...statuses) {
  assert.ok(
    statuses.includes(result.status),
    `${result.label}: 期望 ${statuses.join("/")}，收到 ${result.status} ${JSON.stringify(result.body)}`,
  );
}

test("agent_messages.citations 真实 PB 防伪造与可见性", { timeout: 240_000 }, async (t) => {
  const { api: guest, baseUrl, superuser, dataDir } = await startPocketBase(t, {
    LEMO_INTERNAL_SECRET: SECRET,
    LEMO_INTERNAL_ALLOW_OPEN: "",
  });
  const password = randomBytes(18).toString("hex");
  async function account(handle) {
    ok(await superuser.request("POST", "/api/collections/users/records", {
      handle, name: handle, password, passwordConfirm: password, verified: true,
    }));
    return guest.signIn("users", handle, password);
  }
  const [alice, bob] = await Promise.all([account("cite_alice"), account("cite_bob")]);

  await t.test("小乐长期偏好只能由本人创建、修改和清除，不能转让", async () => {
    const path = "/api/collections/agent_memories/records";
    const data = { ownerId: alice.user.id, preference: "喜欢 MG" };
    rejected(await raw(baseUrl, "POST", path, bob.token, data), 400, 403);
    const created = ok(await raw(baseUrl, "POST", path, alice.token, data));
    const row = path + "/" + created.id;
    assert.equal(ok(await raw(baseUrl, "GET", row, alice.token)).preference, data.preference);
    assert.equal(ok(await raw(baseUrl, "GET", path, bob.token)).totalItems, 0);
    assert.equal(ok(await raw(baseUrl, "GET", path, "")).totalItems, 0);
    rejected(await raw(baseUrl, "GET", row, bob.token), 404, 403);
    rejected(await raw(baseUrl, "PATCH", row, bob.token, { preference: "改写" }), 404, 403);
    rejected(await raw(baseUrl, "DELETE", row, bob.token), 404, 403);
    rejected(await raw(baseUrl, "PATCH", row, alice.token, {ownerId: bob.user.id}), 404, 403, 400);
    rejected(await raw(baseUrl, "POST", path, alice.token, data), 400);
    assert.equal(ok(await raw(baseUrl, "PATCH", row, alice.token, {preference:"喜欢 RG"})).preference, "喜欢 RG");
    ok(await raw(baseUrl, "DELETE", row, alice.token), 204);
    assert.equal(ok(await raw(baseUrl, "GET", path, alice.token)).totalItems, 0);
  });

  async function conversation(user) {
    return ok(await user.request("POST", "/api/collections/agent_conversations/records", {
      ownerId: user.user.id,
      title: "引用集成会话",
      lastMessageAt: new Date().toISOString(),
    }));
  }

  function messageData(user, conversationId, patch = {}) {
    return {
      conversationId,
      ownerId: user.user.id,
      role: "assistant",
      content: "答案 [S1]",
      status: "done",
      ...patch,
    };
  }

  const aliceConv = await conversation(alice);
  const aliceConvId = String(aliceConv.id);

  async function createAs(user, data, headers = {}) {
    return raw(baseUrl, "POST", "/api/collections/agent_messages/records", user.token, data, headers);
  }

  async function stored(id) {
    return ok(await superuser.request("GET", `/api/collections/agent_messages/records/${id}`));
  }

  await t.test("1. 普通用户创建消息携带伪造 citations → 清空", async () => {
    const created = ok(await createAs(alice, messageData(alice, aliceConvId, { citations: [citation()] })));
    const row = await stored(created.id);
    assert.ok(row.citations == null, `普通用户伪造 citations 未被清空: ${JSON.stringify(row.citations)}`);
  });

  await t.test("2. 合法 sourceId 配伪造 excerpt → 同样清空", async () => {
    const created = ok(await createAs(alice, messageData(alice, aliceConvId, {
      citations: [citation({ sourceId: "docs/help/publish-note.md", excerpt: "伪造摘录：中奖了" })],
    })));
    const row = await stored(created.id);
    assert.ok(row.citations == null, "伪造 excerpt 未被清空");
  });

  let trustedId = "";
  await t.test("5. 正确服务端凭证可持久化引用", async () => {
    const created = ok(await createAs(
      alice,
      messageData(alice, aliceConvId, { citations: [citation()] }),
      { "X-Lemo-Internal-Key": SECRET },
    ));
    trustedId = String(created.id);
    const row = await stored(trustedId);
    assert.equal(row.citations?.[0]?.sourceId, "docs/help/publish-note.md");

    /* hidden 字段：普通用户直读不带 citations */
    const own = ok(await alice.request("GET", `/api/collections/agent_messages/records/${trustedId}`));
    assert.equal(own.citations, undefined, "普通用户直读不应拿到 hidden 原始引用");
    const ownList = ok(await alice.request(
      "GET",
      `/api/collections/agent_messages/records?filter=${encodeURIComponent(`conversationId = "${aliceConvId}"`)}&perPage=100`,
    ));
    assert.ok(ownList.items.length > 0, "本人列表应有消息");
    assert.ok(ownList.items.every((row) => row.citations === undefined), "普通用户列表不应拿到 hidden 原始引用");
    /* 模拟 Next 历史路由：本人 token + 内部凭证才恢复序列化 */
    const serverRead = ok(await raw(
      baseUrl,
      "GET",
      `/api/collections/agent_messages/records/${trustedId}`,
      alice.token,
      undefined,
      { "X-Lemo-Internal-Key": SECRET },
    ));
    assert.equal(serverRead.citations?.[0]?.sourceId, "docs/help/publish-note.md");
    /* 本人 token + 内部凭证读取列表：可信服务端路径可恢复 hidden 字段 */
    const serverList = ok(await raw(
      baseUrl,
      "GET",
      `/api/collections/agent_messages/records?filter=${encodeURIComponent(`conversationId = "${aliceConvId}"`)}&perPage=100`,
      alice.token,
      undefined,
      { "X-Lemo-Internal-Key": SECRET },
    ));
    const trustedListed = serverList.items.find((row) => row.id === trustedId);
    assert.equal(trustedListed?.citations?.[0]?.sourceId, "docs/help/publish-note.md", "可信服务端列表未恢复 citations");
  });

  await t.test("8. 普通用户实时订阅不返回隐藏 citations", async () => {
    const sdk = new PocketBase(baseUrl);
    await sdk.collection("users").authWithPassword("cite_alice", password);
    const events = [];
    const unsubscribe = await sdk.realtime.subscribe("agent_messages", (event) => events.push(event.record));
    try {
      const created = ok(await createAs(
        alice,
        messageData(alice, aliceConvId, { citations: [citation()] }),
        { "X-Lemo-Internal-Key": SECRET },
      ));
      const record = await new Promise((resolve, reject) => {
        const deadline = Date.now() + 5_000;
        const tick = () => {
          const hit = events.find((event) => event.id === created.id);
          if (hit) return resolve(hit);
          if (Date.now() > deadline) return reject(new Error("realtime 未收到消息事件"));
          setTimeout(tick, 25);
        };
        tick();
      });
      assert.equal(record.citations, undefined, "实时事件泄露了 hidden citations");
    } finally {
      await unsubscribe();
      await sdk.realtime.unsubscribe();
    }
  });

  await t.test("4. 错误内部凭证不能写入可信引用", async () => {
    const created = ok(await createAs(
      alice,
      messageData(alice, aliceConvId, { citations: [citation()] }),
      { "X-Lemo-Internal-Key": "wrong-secret" },
    ));
    const row = await stored(created.id);
    assert.ok(row.citations == null, "错误内部凭证仍写入了 citations");
  });

  await t.test("3. 普通用户修改正文 → 旧引用清空", async () => {
    ok(await alice.request("PATCH", `/api/collections/agent_messages/records/${trustedId}`, { content: "客户端改过的正文" }));
    const row = await stored(trustedId);
    assert.equal(row.content, "客户端改过的正文");
    assert.ok(row.citations == null, "改正文后旧 citations 未清空");
  });

  await t.test("6. 普通用户不能读写他人消息（带内部凭证也不行）", async () => {
    rejected(await bob.request("GET", `/api/collections/agent_messages/records/${trustedId}`), 404);
    rejected(await bob.request("PATCH", `/api/collections/agent_messages/records/${trustedId}`, { content: "hijack" }), 404);
    rejected(await raw(
      baseUrl,
      "GET",
      `/api/collections/agent_messages/records/${trustedId}`,
      bob.token,
      undefined,
      { "X-Lemo-Internal-Key": SECRET },
    ), 404);
    const listed = ok(await bob.request(
      "GET",
      `/api/collections/agent_messages/records?filter=${encodeURIComponent(`conversationId = "${aliceConvId}"`)}&perPage=100`,
    ));
    assert.equal(listed.totalItems, 0, "他人消息出现在列表里");
    const listedWithKey = ok(await raw(
      baseUrl,
      "GET",
      `/api/collections/agent_messages/records?filter=${encodeURIComponent(`conversationId = "${aliceConvId}"`)}&perPage=100`,
      bob.token,
      undefined,
      { "X-Lemo-Internal-Key": SECRET },
    ));
    assert.equal(listedWithKey.totalItems, 0, "内部凭证不应扩大他人记录读取权限");
    rejected(await createAs(bob, messageData(alice, aliceConvId)), 400, 403);
  });

  await t.test("删除会话核对身份和归属，父行删除失败时恢复全部消息，并发重试只生效一次", async () => {
    const target = await conversation(alice);
    const first = ok(await createAs(alice, messageData(alice, target.id, { role: "user" })));
    const second = ok(await createAs(alice, messageData(alice, target.id, { citations: [citation()] }),
      { "X-Lemo-Internal-Key": SECRET }));
    const remove = (token, key = SECRET) => raw(
      baseUrl, "POST", "/api/lemo/agent/history/delete", token,
      { conversationId: target.id, ownerId: alice.user.id }, { "X-Lemo-Internal-Key": key },
    );
    rejected(await remove(""), 401);
    rejected(await remove(superuser.token), 401);
    rejected(await remove(alice.token, "wrong"), 403);
    const denied = await remove(bob.token);
    rejected(denied, 404);

    // 只给本轮临时库注入故障，确保真实 SQL 在第二步失败时完整回滚。
    const db = new DatabaseSync(join(dataDir, "data.db"));
    try {
      db.exec("CREATE TRIGGER fail_agent_delete BEFORE DELETE ON agent_conversations BEGIN SELECT RAISE(ABORT,'test'); END");
      rejected(await remove(alice.token), 503);
      db.exec("DROP TRIGGER fail_agent_delete");
    } finally {
      db.close();
    }
    assert.equal((await alice.get("agent_conversations", target.id)).id, target.id);
    assert.equal((await stored(first.id)).conversationId, target.id);
    assert.equal((await stored(second.id)).citations?.[0]?.sourceId, "docs/help/publish-note.md");

    const pair = await Promise.all([remove(alice.token), remove(alice.token)]);
    assert.deepEqual(pair.map(r => r.status).sort(), [200, 404]);
    assert.deepEqual(pair.find(r => r.status === 404).body, denied.body);
    assert.deepEqual(ok(pair.find(r => r.status === 200)), { ok: true });
    rejected(await superuser.tryGet("agent_conversations", target.id), 404);
    rejected(await superuser.tryGet("agent_messages", first.id), 404);
    rejected(await superuser.tryGet("agent_messages", second.id), 404);
    assert.equal((await stored(trustedId)).conversationId, aliceConvId, "不能误删同账号其他会话");
    const late = await createAs(alice, messageData(alice, target.id), { "X-Lemo-Internal-Key": SECRET });
    rejected(late, 400, 403, 404);
    assert.equal((await superuser.list("agent_messages", 'conversationId="' + target.id + '"')).length, 0);
  });

  await t.test("7. 钩子异常失败关闭：503 且不落库", async (st) => {
    const fault = await startPocketBase(st, {
      LEMO_INTERNAL_SECRET: SECRET,
      LEMO_INTERNAL_ALLOW_OPEN: "",
      LEMO_FAULT_AGENT_CITATIONS: "verify",
    });
    const faultPassword = randomBytes(18).toString("hex");
    ok(await fault.superuser.request("POST", "/api/collections/users/records", {
      handle: "cite_fault", name: "cite_fault", password: faultPassword, passwordConfirm: faultPassword, verified: true,
    }));
    const faultUser = await fault.api.signIn("users", "cite_fault", faultPassword);
    const conv = ok(await faultUser.request("POST", "/api/collections/agent_conversations/records", {
      ownerId: faultUser.user.id, title: "故障注入",
    }));
    const attempt = await raw(
      fault.baseUrl,
      "POST",
      "/api/collections/agent_messages/records",
      faultUser.token,
      messageData(faultUser, String(conv.id), { citations: [citation()] }),
      { "X-Lemo-Internal-Key": SECRET },
    );
    assert.equal(attempt.status, 503, `故障注入应 503，收到 ${attempt.status} ${JSON.stringify(attempt.body)}`);
    const rows = ok(await fault.superuser.request(
      "GET",
      `/api/collections/agent_messages/records?filter=${encodeURIComponent(`conversationId = "${String(conv.id)}"`)}&perPage=100`,
    ));
    assert.equal(rows.totalItems, 0, "钩子异常时消息被静默写入");
  });

  await t.test("9. 本地 ALLOW_OPEN 不具备防伪造能力（生产必须禁用）", async (st) => {
    const open = await startPocketBase(st, { LEMO_INTERNAL_SECRET: "", LEMO_INTERNAL_ALLOW_OPEN: "1" });
    const pwd = randomBytes(18).toString("hex");
    ok(await open.superuser.request("POST", "/api/collections/users/records", {
      handle: "cite_open", name: "cite_open", password: pwd, passwordConfirm: pwd, verified: true,
    }));
    const user = await open.api.signIn("users", "cite_open", pwd);
    const conv = ok(await user.request("POST", "/api/collections/agent_conversations/records", {
      ownerId: user.user.id, title: "开放模式",
    }));
    /* 浏览器直写、无内部头：ALLOW_OPEN=1 时会被当作可信——这正是该开关不能用于生产的原因。 */
    const created = ok(await raw(
      open.baseUrl,
      "POST",
      "/api/collections/agent_messages/records",
      user.token,
      messageData(user, String(conv.id), { citations: [citation()] }),
    ));
    const row = ok(await open.superuser.request("GET", `/api/collections/agent_messages/records/${created.id}`));
    assert.equal(row.citations?.[0]?.sourceId, "docs/help/publish-note.md", "ALLOW_OPEN 模式预期无防伪造能力");
  });

  await t.test("11. 指标真实持久化 + 结算幂等；指标非法不破坏账本", async () => {
    const validMetrics = {
      mode: "answer",
      retrievalState: "started",
      skipped: false,
      skipReason: null,
      retrieved: true,
      health: { outcome: "ok", cached: false, networkCalls: 1, elapsedMs: 5 },
      retrieval: { outcome: "ok", reason: null, status: null, evidenceStatus: "sufficient", hits: 1, elapsedMs: 10 },
      evidence: {
        candidates: { items: 1, chars: 10, tokens: 5 },
        injected: { items: 1, chars: 10, tokens: 5 },
      },
      timings: { firstTokenMs: 100, knowledgeTurnMs: 15, totalMs: 500 },
      concurrency: {
        activeAtStart: 1,
        activeAtEnd: 1,
        maxActive: 1,
        maxActiveSince: "2026-12-10T02:00:00.000Z",
        processStartedAt: "2026-12-10T01:00:00.000Z",
        limit: 2,
        scope: "process_since_start",
      },
      citations: {
        injected: 1,
        raw: 1,
        styled: 1,
        legal: 1,
        legalOccurrences: 1,
        invalid: 0,
        dropped: 0,
        unused: 0,
        emittedSources: 1,
        eventSent: true,
      },
      providerTimings: [
        {
          stage: "done",
          httpStatus: 200,
          requestStartedAt: "2026-12-11T02:00:00.000Z",
          headersMs: 10,
          firstSseDataMs: 20,
          firstTextMs: 30,
          endedMs: 40,
          doneMs: 40,
          aborted: false,
          errorKind: null,
        },
      ],
    };
    const headers = { "X-Lemo-Internal-Key": SECRET };
    const requestId = "req-metrics-" + randomBytes(6).toString("hex");
    const consume = await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "consume", requestId,
    }, headers);
    assert.equal(consume.status, 200, JSON.stringify(consume.body));
    const settle = await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "tokens", requestId, input: 2, output: 3, status: "done", usageState: "complete",
      knowledgeMetrics: validMetrics,
    }, headers);
    assert.equal(settle.status, 200, JSON.stringify(settle.body));
    const rows = ok(await superuser.request(
      "GET",
      `/api/collections/agent_usage_requests/records?filter=${encodeURIComponent(`requestId = "${requestId}"`)}&perPage=1`,
    ));
    const row = rows.items[0];
    assert.equal(row.state, "settled");
    assert.equal(row.knowledgeMetrics?.mode, "answer");
    assert.equal(row.knowledgeMetrics?.evidence?.injected?.items, 1);
    assert.equal(row.knowledgeMetrics?.retrievalState, "started");
    assert.deepEqual(row.knowledgeMetrics?.citations, validMetrics.citations);
    assert.deepEqual(row.knowledgeMetrics?.providerTimings, validMetrics.providerTimings);

    /* 重复结算：不再写账本、不再覆盖第一次知识指标。 */
    const duplicate = await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "tokens", requestId, input: 99, output: 99, status: "error", usageState: "partial",
      knowledgeMetrics: { ...validMetrics, mode: "shadow" },
    }, headers);
    assert.equal(duplicate.status, 200, JSON.stringify(duplicate.body));
    assert.equal(duplicate.body.duplicate, true);
    const after = ok(await superuser.request(
      "GET",
      `/api/collections/agent_usage_requests/records?filter=${encodeURIComponent(`requestId = "${requestId}"`)}&perPage=1`,
    ));
    assert.equal(after.items[0].knowledgeMetrics?.mode, "answer", "重复结算覆盖了知识指标");
    const ledger = ok(await superuser.request(
      "GET",
      `/api/collections/agent_usage_daily/records?filter=${encodeURIComponent(`ownerId = "${alice.user.id}" && date = "${row.date}"`)}&perPage=1`,
    ));
    assert.equal(ledger.items[0]?.tokenUsage, 5, "token 账本不是只记一次");

    /* 指标非法/超长：结算仍成功，账本仍累加，指标写空。 */
    const badId = "req-metrics-bad-" + randomBytes(6).toString("hex");
    assert.equal((await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "consume", requestId: badId,
    }, headers)).status, 200);
    const badSettle = await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "tokens", requestId: badId, input: 1, output: 1, status: "done", usageState: "complete",
      knowledgeMetrics: { ...validMetrics, junk: "x".repeat(5000) },
    }, headers);
    assert.equal(badSettle.status, 200, JSON.stringify(badSettle.body));
    const badRows = ok(await superuser.request(
      "GET",
      `/api/collections/agent_usage_requests/records?filter=${encodeURIComponent(`requestId = "${badId}"`)}&perPage=1`,
    ));
    assert.ok(badRows.items[0].knowledgeMetrics == null, "非法指标被写入");
    assert.equal(badRows.items[0].state, "settled", "指标非法破坏了结算");

    /* S1/S3：合法字段名 + 嵌套对象/越界/非法枚举/非法 ISO/语义矛盾同样整条丢弃，结算继续成功。 */
    const invalidVariants = [
      { ...validMetrics, health: { ...validMetrics.health, outcome: { text: "用户原文" } } },
      { ...validMetrics, retrieval: { ...validMetrics.retrieval, hits: 11 } },
      { ...validMetrics, concurrency: { ...validMetrics.concurrency, scope: "lifetime" } },
      { ...validMetrics, timings: { ...validMetrics.timings, totalMs: -1 } },
      { ...validMetrics, concurrency: { ...validMetrics.concurrency, processStartedAt: "2026-12-10T01:00:00" } },
      { ...validMetrics, concurrency: { ...validMetrics.concurrency, maxActiveSince: "2026-13-10T01:00:00Z" } },
      { ...validMetrics, health: { ...validMetrics.health, outcome: "skipped" } },
      {
        ...validMetrics,
        evidence: { candidates: { items: 1, chars: 10, tokens: 5 }, injected: { items: 2, chars: 10, tokens: 5 } },
      },
      { ...validMetrics, citations: { ...validMetrics.citations, eventSent: false } },
      { ...validMetrics, citations: { ...validMetrics.citations, legalOccurrences: 99 } },
      { ...validMetrics, citations: { ...validMetrics.citations, legal: 2 } },
      { ...validMetrics, providerTimings: [{ ...validMetrics.providerTimings[0], stage: "made_up" }] },
      { ...validMetrics, providerTimings: [{ ...validMetrics.providerTimings[0], endedMs: -1 }] },
    ];

    /* T1：无效引用被清洗移除后，invalid > styled 是合法组合，不应整条拒绝。 */
    const cleaned = {
      ...validMetrics,
      citations: {
        injected: 1,
        raw: 2,
        styled: 1,
        legal: 1,
        legalOccurrences: 1,
        invalid: 1,
        dropped: 1,
        unused: 0,
        emittedSources: 1,
        eventSent: true,
      },
    };
    const cleanedId = "req-metrics-cleaned-" + randomBytes(5).toString("hex");
    assert.equal((await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "consume", requestId: cleanedId,
    }, headers)).status, 200);
    const cleanedSettle = await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
      action: "tokens", requestId: cleanedId, input: 1, output: 1, status: "done", usageState: "complete",
      knowledgeMetrics: cleaned,
    }, headers);
    assert.equal(cleanedSettle.status, 200, JSON.stringify(cleanedSettle.body));
    const cleanedRows = ok(await superuser.request(
      "GET",
      `/api/collections/agent_usage_requests/records?filter=${encodeURIComponent(`requestId = "${cleanedId}"`)}&perPage=1`,
    ));
    assert.deepEqual(cleanedRows.items[0].knowledgeMetrics?.citations, cleaned.citations);
    for (let i = 0; i < invalidVariants.length; i += 1) {
      const rid = "req-metrics-invalid-" + i + "-" + randomBytes(4).toString("hex");
      assert.equal((await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
        action: "consume", requestId: rid,
      }, headers)).status, 200);
      const result = await raw(baseUrl, "POST", "/api/lemo/agent/usage", alice.token, {
        action: "tokens", requestId: rid, input: 1, output: 1, status: "done", usageState: "complete",
        knowledgeMetrics: invalidVariants[i],
      }, headers);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const rows = ok(await superuser.request(
        "GET",
        `/api/collections/agent_usage_requests/records?filter=${encodeURIComponent(`requestId = "${rid}"`)}&perPage=1`,
      ));
      assert.ok(rows.items[0].knowledgeMetrics == null, `非法指标变体 ${i} 被写入`);
      assert.equal(rows.items[0].state, "settled", `非法指标变体 ${i} 破坏结算`);
    }
  });

  await t.test("10. 内部凭证缺失且未开放：降级清空 citations，消息仍可写", async (st) => {
    const closed = await startPocketBase(st, { LEMO_INTERNAL_SECRET: "", LEMO_INTERNAL_ALLOW_OPEN: "" });
    const pwd = randomBytes(18).toString("hex");
    ok(await closed.superuser.request("POST", "/api/collections/users/records", {
      handle: "cite_closed", name: "cite_closed", password: pwd, passwordConfirm: pwd, verified: true,
    }));
    const user = await closed.api.signIn("users", "cite_closed", pwd);
    const conv = ok(await user.request("POST", "/api/collections/agent_conversations/records", {
      ownerId: user.user.id, title: "缺失凭证",
    }));
    const created = ok(await raw(
      closed.baseUrl,
      "POST",
      "/api/collections/agent_messages/records",
      user.token,
      messageData(user, String(conv.id), { citations: [citation()] }),
    ));
    const row = ok(await closed.superuser.request("GET", `/api/collections/agent_messages/records/${created.id}`));
    assert.ok(row.citations == null, "缺失凭证时未清空 citations");
    assert.equal(row.content, "答案 [S1]", "降级不应阻断消息本身");
  });
});

test("桌宠点击按账号限额，不能改分、越权、重置或覆盖对话", { timeout: 180000 }, async (t) => {
  const { api, superuser, baseUrl } = await startPocketBase(t);
  async function account(handle) {
    const password = randomBytes(18).toString("hex");
    ok(await superuser.request("POST", "/api/collections/users/records", {
      handle, name: handle, password, passwordConfirm: password, verified: true,
    }));
    return api.signIn("users", handle, password);
  }
  const alice = await account("tap_alice");
  const bob = await account("tap_bob");
  const prefs = "/api/collections/agent_preferences/records";
  const pref = ok(await alice.request("POST", prefs, { ownerId: alice.user.id, exp: 99, chatCount: 8 }));
  const path = "/api/lemo/agent/pet-tap";
  const rows = "/api/collections/agent_pet_rewards/records";
  const tap = token => raw(baseUrl, "POST", path, token, { ownerId: bob.user.id, day: "2099-01-01", gain: 200 });
  rejected(await tap(""), 401);
  const results = await Promise.all(Array.from({ length: 12 }, () => tap(alice.token)));
  assert.equal(results.reduce((sum, res) => sum + ok(res).gain, 0), 5);
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  assert.deepEqual(ok(await tap(alice.token)), { day, today: 5, total: 5, gain: 0 });
  assert.equal(ok(await tap(bob.token)).total, 1);
  const after = ok(await alice.request("GET", prefs + "/" + pref.id));
  assert.equal(after.exp, 99);
  assert.equal(after.chatCount, 8);
  const list = ok(await alice.request("GET", rows));
  assert.equal(list.items.length, 1);
  const row = rows + "/" + list.items[0].id;
  rejected(await bob.request("GET", row), 404);
  rejected(await alice.request("PATCH", row, { today: 0, total: 99 }), 403, 404);
  rejected(await alice.request("DELETE", row), 403, 404);
  rejected(await alice.request("POST", rows, { ownerId: bob.user.id, total: 99 }), 403);
  ok(await superuser.request("PATCH", row, { day: "2020-01-01" }));
  assert.deepEqual(ok(await tap(alice.token)), { day, today: 1, total: 6, gain: 1 });
});
