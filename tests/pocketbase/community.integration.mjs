import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { startPocketBase } from "./instance.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, copyFile } from "node:fs/promises";
import { Pb } from "../../worker/pb.mjs";

const comments = "comments";
const parts = "mod_parts";
const notifications = "notifications";
const photoBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5sAAAAASUVORK5CYII=", "base64");
const relationCounts = [
  { collection: "mod_part_likes", count: "likeCount" },
  { collection: "mod_part_favorites", count: "favoriteCount" },
];

function rejected(result, ...statuses) {
  assert.ok(statuses.includes(result.status), `${result.label}: 期望 ${statuses.join("/")}，收到 ${result.status} ${JSON.stringify(result.body)}`);
}

function duplicate(result) {
  rejected(result, 400);
  assert.ok(
    Object.values(result.body.data ?? {}).some(({ code }) => code === "validation_not_unique"),
    `${result.label}: 缺少唯一约束错误 ${JSON.stringify(result.body)}`,
  );
}

test("真实 PocketBase 的社区读写", { timeout: 240_000 }, async (t) => {
  const { api: guest, baseUrl, superuser, superuserCredentials } = await startPocketBase(t);
  const password = randomBytes(18).toString("hex");
  await t.test("对账 CLI 可从真实库读取迁移后的记录", async () => {
    const email = "integrity-tool@example.invalid";
    await superuser.create("_superusers", { email, password, passwordConfirm: password });
    const cli = fileURLToPath(new URL("../../scripts/comment-integrity.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cli, "--url", baseUrl, "--json"], {
      env: { ...process.env, LEMO_PB_ADMIN_EMAIL: email, LEMO_PB_ADMIN_PASSWORD: password },
      encoding: "utf8",
      timeout: 10000,
    });
    assert.ok([0, 1].includes(result.status), result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.summary.comments, (await superuser.list("comments", "")).length);
    assert.equal(report.summary.posts, (await superuser.list("posts", "")).length);
    assert.equal(result.status, report.issues.length ? 1 : 0);
  });
  async function account(handle, isAdmin = false) {
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return guest.signIn("users", handle, password);
  }
  const [alice, bob, author, admin] = await Promise.all([
    account("integration_a"), account("integration_b"),
    account("integration_author"), account("integration_admin", true),
  ]);
  const flags = await admin.request("GET", "/api/lemo/self-flags");
  assert.equal(flags.status, 200);
  assert.equal(flags.body.isAdmin, true, "后台账号需要是站内管理员");
  const idOf = (actor) => actor.user.id;

  /* V3.1.1：guard 的「改值续行静默回滚」必须在真 PB 上成立——请求 200、资料字段照常生效，
     四个特权字段 + handle 读回来必须还是原值。 */
  await t.test("普通用户改自己 isAdmin/verified/isBanned/handle → 200 但值被静默回滚", async () => {
    const aid = idOf(alice);
    const before = await superuser.get("users", aid);
    await alice.update("users", aid, {
      isAdmin: true,
      verified: true,
      isBanned: true,
      bannedUntil: "2099-01-01 00:00:00",
      handle: "hacked_handle",
    });
    const after = await superuser.get("users", aid);
    assert.equal(after.isAdmin, before.isAdmin, "isAdmin 必须回滚");
    assert.equal(after.verified, before.verified, "verified 必须回滚");
    assert.equal(after.isBanned, before.isBanned, "isBanned 必须回滚");
    assert.equal(after.bannedUntil, before.bannedUntil, "bannedUntil 必须回滚");
    assert.equal(after.handle, before.handle, "handle 必须回滚");

    /* 改值续行：同一请求里的普通字段不受影响（读完还原，别影响后续用例） */
    await alice.update("users", aid, { name: "alice-renamed" });
    assert.equal((await superuser.get("users", aid)).name, "alice-renamed");
    await alice.update("users", aid, { name: before.name });
  });

  await t.test("管理员只能经专用接口授权，撤销后原会话立即失去跨账号查看权限", async () => {
    const target = await account("int_flag_revoke");
    const id = idOf(target);
    const current = async () => {
      const result = await target.request("GET", "/api/lemo/self-flags");
      assert.equal(result.status, 200);
      return result.body.isAdmin;
    };
    const setAdmin = async (isAdmin) => {
      const response = await admin.request("POST", "/api/lemo/set-user-flag", { id, patch: { isAdmin } });
      assert.equal(response.status, 200);
      assert.equal(await current(), isAdmin);
    };
    await admin.update("users", id, { isAdmin: true });
    assert.equal(await current(), false);
    const report = (reporterId, targetId) => superuser.create("reports", {
      targetKind: "post", targetId, postId: targetId, reason: "abuse", reporterId, status: "pending",
    });
    const own = await report(id, "flag-own");
    const other = await report(idOf(bob), "flag-other");
    await setAdmin(true);
    assert.ok((await target.list("reports", "")).some(row => row.id === other.id));
    await setAdmin(false);
    assert.deepEqual((await target.list("reports", "")).map(row => row.id), [own.id]);
    await superuser.remove("reports", own.id);
    await superuser.remove("reports", other.id);
  });

  await t.test("注销只允许本人验证当前密码，旧删除接口不可绕过", async () => {
    const leaving = await account("int_close_me");
    const uid = idOf(leaving);
    const route = "/api/lemo/account/close";
    const body = { accountId: uid, confirm: "注销账号", password };
    const record = "/api/collections/users/records/" + uid;
    assert.equal((await guest.request("POST", route, body)).status, 401);
    assert.equal((await leaving.request("DELETE", record)).status, 403);
    for (const invalid of [{ accountId: idOf(alice) }, { confirm: "" }, { password: "wrong" }]) {
      assert.equal((await leaving.request("POST", route, { ...body, ...invalid })).status, 400);
    }
    assert.equal((await admin.request("POST", route, { ...body, accountId: idOf(admin) })).status, 403);
    const banned = await account("int_close_banned");
    await superuser.update("users", idOf(banned), { isBanned: true, bannedUntil: "2099-12-31 23:59:59" });
    // 封禁会立即轮换令牌，先由认证中间件拒绝。
    assert.equal((await banned.request("POST", route, { ...body, accountId: idOf(banned) })).status, 401);
    assert.equal((await superuser.get("users", idOf(banned))).isBanned, true);
    assert.equal((await superuser.get("users", uid)).id, uid);
    assert.equal((await leaving.request("POST", route, body)).body.closed, true);
    assert.equal((await superuser.request("GET", record)).status, 404);
    assert.equal((await leaving.request("POST", route, body)).status, 401);
    assert.equal((await superuser.get("users", idOf(alice))).id, idOf(alice));
  });

  let sequence = 0;
  function newPart(values = {}) {
    const data = {
      authorId: idOf(author), title: "集成测试改件", license: "online", status: "published", ...values,
    };
    const form = new FormData();
    for (const [field, value] of Object.entries(data)) form.set(field, String(value));
    form.set("effectPhotos", new Blob([photoBytes], { type: "image/png" }), "sample.png");
    return author.create(parts, form);
  }
  function newPost(values = {}) {
    return author.create("posts", {
      legacyId: `integration_post_${++sequence}`, authorId: idOf(author), title: "集成测试帖子",
      kind: "text", status: "published", ...values,
    });
  }
  function commentData(actor, postId, targetType, values = {}) {
    return {
      legacyId: `integration_comment_${++sequence}`, postId, targetType,
      authorId: idOf(actor), authorName: actor.user.name, text: "集成测试评论", ...values,
    };
  }
  function relationData(actor, part) {
    return { ownerId: idOf(actor), partId: part.id };
  }
  const scope = (field, id) => `${field} = "${id}"`;
  const commentsFor = (actor, targetId) => actor.list(comments, scope("postId", targetId));
  const notifsFor = (actor, targetId) => actor.list(notifications, scope("postId", targetId));

  await t.test("通知已读游标按本人快照单调推进，列表与徽标保持毫秒精度", async () => {
    const endpoint = "/api/lemo/notifications/read";
    const preference = "/api/collections/user_prefs/records";
    const accountId = idOf(alice);
    const otherId = idOf(bob);
    const seed = (ownerId, name) => superuser.create(notifications, {
      legacyId: `integration_notice_${name}`, ownerId, kind: "system", text: name, time: new Date().toISOString(),
    });
    const first = await seed(accountId, "snapshot");
    await new Promise((resolve) => setTimeout(resolve, 15));
    const newer = await seed(accountId, "after_snapshot");
    const someoneElse = await seed(otherId, "private");
    rejected(await guest.request("POST", endpoint, { through: first.created }), 401);
    rejected(await alice.request("POST", endpoint, { through: "invalid" }), 400);

    const read = await alice.request("POST", endpoint, { through: first.created, ownerId: otherId });
    assert.equal(read.status, 200);
    assert.equal(read.body.readAt, first.created);
    const bound = new URLSearchParams({ filter: `created > "${read.body.readAt}"`, perPage: "1" });
    const unread = await alice.request("GET", "/api/collections/notifications/records?" + bound);
    assert.equal(unread.status, 200);
    assert.equal(unread.body.totalItems, 1);
    assert.equal(unread.body.items[0].id, newer.id);
    const foreignPrefs = await bob.request("GET", preference);
    assert.equal(foreignPrefs.body.totalItems, 0);

    const writes = await Promise.all([first.created, someoneElse.created, newer.created].map((through) =>
      alice.request("POST", endpoint, { through })));
    assert.ok(writes.every(({ status }) => status === 200));
    const prefs = await alice.request("GET", preference);
    assert.equal(prefs.body.totalItems, 1);
    assert.equal(prefs.body.items[0].notifReadAt, newer.created);
    const stale = await alice.request("POST", endpoint, { through: first.created });
    assert.equal(stale.body.readAt, newer.created);
    const blocked = await bob.request("GET", preference + "/" + prefs.body.items[0].id);
    rejected(blocked, 404);
    for (const item of [first, newer, someoneElse]) await superuser.remove(notifications, item.id);
  });

  await t.test("展台跨设备共享顺序，匿名读取不泄露私密字段，只有本人可调整", async () => {
    const path = "/api/lemo/cabinet/stage";
    const save = (client, previous, ids) => client.request("PUT", path, { previous, ids });
    async function create(key, photo = true) {
      const form = new FormData();
      form.set("ownerId", idOf(alice));
      form.set("legacyId", key);
      form.set("modelName", key);
      form.set("status", "display");
      form.set("note", "私人备注");
      form.set("price", "100");
      if (photo) form.set("photo", new Blob([photoBytes], { type: "image/png" }), "stage.png");
      form.set("isPublic","true");
      return alice.create("owned_models", form);
    }
    const a = await create("stage-a");
    const b = await create("stage-b");
    const blank = await create("stage-blank", false);
    const order = [b.legacyId, a.legacyId];
    rejected(await save(guest, [], order), 401);
    rejected(await save(bob, [], order), 400);
    rejected(await save(alice, [], [blank.legacyId]), 400);
    rejected(await save(alice, [], [a.legacyId, a.legacyId]), 400);
    rejected(await save(alice, [], ["1", "2", "3", "4", "5", "6"]), 400);
    const saved = await save(alice, [], order);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    rejected(await save(alice, [], [a.legacyId]), 409);
    const read = async () => {
      const { body } = await guest.request("GET", "/api/collections/cabinet_stages/records?expand=items");
      return body.items.find(row => row.owner === idOf(alice));
    };
    const stage = await read();
    assert.deepEqual(stage.items, [b.id, a.id]);
    assert.equal(stage.expand.items.length, 2);
    for (const item of stage.expand.items) {
      for (const key of ["note", "price", "buildLog"]) assert.equal(key in item, false);
    }
    rejected(await bob.tryUpdate("cabinet_stages", stage.id, { items: [] }), 403);
    await alice.remove("owned_models", b.id);
    assert.deepEqual((await read()).items, [a.id]);
    assert.equal((await save(alice, [a.legacyId], [])).status, 200);
    assert.deepEqual((await read()).items, []);
    for (const row of [a, blank]) await alice.remove("owned_models", row.id);
  });

  await t.test("公开实体藏品仅返回展示字段，本人可读取和更新私密字段", async () => {
    const collection = "owned_models";
    const original = { price: 125, note: "本人备注", buildLog: ["本人制作日志"] };
    const item = await alice.create(collection, {
      legacyId: "integration-cabinet-privacy", isPublic: true, ownerId: idOf(alice),
      modelName: "展示藏品", status: "display", craftNote: "公开制作说明", ...original,
    });
    for (const reader of [guest, bob, admin]) {
      const listed = await reader.list(collection, scope("id", item.id));
      assert.equal(listed.length, 1);
      for (const row of [listed[0], await reader.get(collection, item.id)]) {
        assert.equal(row.modelName, "展示藏品");
        for (const key of Object.keys(original)) assert.equal(Object.hasOwn(row, key), false, key);
      }
      const response = await reader.request("GET", "/api/collections/owned_models/records?filter=price%3D125");
      rejected(response, 400);
    }
    const changed = { price: 19.95, note: "已更新备注", buildLog: ["已更新日志"] };
    for (const [key, value] of Object.entries(original)) {
      assert.deepEqual((await alice.get(collection, item.id))[key], value);
    }
    const saved = await alice.update(collection, item.id, changed);
    const [listed] = await alice.list(collection, scope("id", item.id));
    for (const [key, value] of Object.entries(changed)) {
      assert.deepEqual(saved[key], value);
      assert.deepEqual(listed[key], value);
    }
    const conflict = await alice.tryUpdate(collection, item.id, { expectedUpdatedAt: "stale", note: "错版" });
    rejected(conflict, 400);
    assert.equal(conflict.body.data.expectedUpdatedAt.code, "cabinet_conflict");
    const photoUpdate = new FormData();
    photoUpdate.set("expectedUpdatedAt", saved.updated);
    photoUpdate.set("photo", new Blob([photoBytes], { type: "image/png" }), "sample.png");
    const afterPhoto = await alice.update(collection, item.id, photoUpdate);
    for (const [key, value] of Object.entries(changed)) assert.deepEqual(afterPhoto[key], value);
    assert.equal(afterPhoto.photo.length, 1);
    const cleared = await alice.update(collection, item.id, { price: null, note: "", buildLog: [] });
    assert.equal(cleared.price, 0);
    assert.equal(cleared.note, "");
    assert.deepEqual(cleared.buildLog, []);

    /* 指南 11：制作说明是公开列——游客/其他账号可读，但改写仍只限本人 */
    for (const reader of [guest, bob, admin]) {
      assert.equal((await reader.get(collection, item.id)).craftNote, "公开制作说明");
    }
    const craft = { craftNote: "公开制作说明-作者更新" };
    const craftSaved = await alice.update(collection, item.id, craft);
    assert.equal(craftSaved.craftNote, craft.craftNote);
    assert.equal((await guest.get(collection, item.id)).craftNote, craft.craftNote);
    rejected(await bob.tryUpdate(collection, item.id, { craftNote: "别人改写" }), 400, 404);
  });

  await t.test("同一用户并发新增相同编号仅一条，不影响其他用户", async () => {
    const data = { legacyId: "integration-owner-race", modelName: "重试", status: "display", isPublic: false };
    const create = user => user.tryCreate("owned_models", { ...data, ownerId: idOf(user) });
    const results = await Promise.all([create(alice), create(alice)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    assert.equal((await create(bob)).status, 200);
    assert.equal((await alice.list("owned_models", scope("legacyId", data.legacyId))).length, 1);
  });

  await t.test("公开收藏集游客可读，非作者不能改写", async () => {
    const collection = "collection_sets";
    const publicSet = await alice.create(collection, {
      legacyId: "integration_set_public", ownerId: idOf(alice), ownerHandle: "integration_a",
      title: "集成公开收藏集", subtitle: "副标题",
      blocks: [{ id: "b1", kind: "paragraph", text: "作者编排段落" }],
      updatedAt: new Date().toISOString(), isPublic: true,
    });
    for (const reader of [guest, bob]) {
      const listed = await reader.list(collection, scope("id", publicSet.id));
      assert.equal(listed.length, 1);
      assert.equal(listed[0].title, "集成公开收藏集");
      assert.equal((await reader.get(collection, publicSet.id)).blocks[0].text, "作者编排段落");
    }
    rejected(await bob.tryUpdate(collection, publicSet.id, { title: "别人改写" }), 400, 404);
    const saved = await alice.update(collection, publicSet.id, { title: "作者更新后的标题" });
    assert.equal(saved.title, "作者更新后的标题");
    const results = await Promise.all(["甲", "乙"].map(title =>
      alice.tryUpdate(collection, publicSet.id, { title, expectedUpdatedAt: saved.updated })));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    assert.equal(results.find(r => r.status === 400).body.data.expectedUpdatedAt.code, "cabinet_conflict");
    await alice.remove(collection, publicSet.id);
  });

  await t.test("设计师索引只统计已发布作品，草稿不计入", async () => {
    /* 与 src/lib/api/modparts/catalog.ts listDesignersPage 同口径：
       filter status="published" → 按 authorId 聚合；草稿作者不进列表。
       用独立账号做夹具，避免影响后续「投稿已满」等按 alice 计数. */
    const pubOwner = await account("int_design_pub");
    const draftOwner = await account("int_design_draft");
    const pubForm = new FormData();
    pubForm.set("authorId", idOf(pubOwner));
    pubForm.set("title", "设计师索引夹具-已发布");
    pubForm.set("license", "online");
    pubForm.set("status", "published");
    pubForm.set("effectPhotos", new Blob([photoBytes], { type: "image/png" }), "sample.png");
    const pub = await pubOwner.create(parts, pubForm);
    const draft = await superuser.create(parts, {
      authorId: idOf(draftOwner), title: "设计师索引夹具-草稿", license: "online", status: "draft",
    });

    const rows = [];
    let page = 1;
    for (;;) {
      const res = await guest.request("GET", `/api/collections/mod_parts/records?perPage=200&page=${page}&filter=status%3D%22published%22&fields=id,authorId`);
      assert.equal(res.status, 200);
      rows.push(...res.body.items);
      if (page >= res.body.totalPages) break;
      page += 1;
    }
    const authors = new Set(rows.map((row) => row.authorId));
    assert.ok(authors.has(idOf(pubOwner)), "已发布作品的作者应进索引");
    assert.ok(!authors.has(idOf(draftOwner)), "只有草稿的作者不应进索引");
    await superuser.remove(parts, pub.id);
    await superuser.remove(parts, draft.id);
  });

  await t.test("论坛同时间翻页不漏帖，等值过滤排除广告及草稿", async () => {
    const title = "并列翻页夹具";
    const time = "2026-12-16T08:00:00Z";
    const rows = [];
    for (const extra of [{}, {}, {}, { isAd: true }, { status: "draft" }]) {
      rows.push(await superuser.create("posts", {
        legacyId: `integration_feed_${++sequence}`, authorId: idOf(author),
        kind: "text", title, time, lastReplyTime: time, status: "published", ...extra,
      }));
    }
    const expected = rows.slice(0, 3).map(row => row.id).sort();
    for (const sort of ["-pinned,-lastReplyTime,id", "-pinned,-time,id", "-pinned,-repliesCount,-likes,id", "-time,id"]) {
      const ids = [];
      for (const page of ["1", "2"]) {
        const params = new URLSearchParams({
          filter: `status="published" && isAd=false && title="${title}"`,
          sort, page, perPage: "2", fields: "id,title,legacyId,photo",
        });
        const res = await guest.request("GET", "/api/collections/posts/records?" + params);
        assert.equal(res.status, 200);
        assert.equal(res.body.totalItems, 3);
        ids.push(...res.body.items.map(row => row.id));
      }
      assert.deepEqual(ids, expected);
    }
    for (const row of rows) await superuser.remove("posts", row.id);
  });

  await t.test("全局搜索只命中已发布笔记的标题/摘要/标签", async () => {
    /* 与 src/lib/api/posts/queries.ts buildSearchPostFilter 同口径：
       标题/摘要/作者名 LIKE + 标签 JSON 元素匹配；未发布不进结果 */
    const keyword = "搜索夹具";
    const quoted = '"' + keyword + '"';
    const filter = `status="published" && (title~${JSON.stringify(keyword)} || excerpt~${JSON.stringify(keyword)} || authorName~${JSON.stringify(keyword)} || tags~${JSON.stringify(quoted)})`;
    const titleHit = await newPost({ title: "标题命中 " + keyword });
    const excerptHit = await newPost({ title: "普通标题", excerpt: "摘要里有" + keyword });
    const tagHit = await newPost({ title: "标签帖", tags: [keyword] });
    const draft = await superuser.create("posts", {
      legacyId: `integration_search_draft_${++sequence}`, authorId: idOf(author), authorName: author.user.name,
      authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"] }, title: keyword + "草稿", kind: "text",
      status: "draft", time: new Date().toISOString(), lastReplyTime: new Date().toISOString(),
      excerpt: keyword, covers: [], tags: [], comments: [],
    });
    const query = new URLSearchParams({ filter, perPage: "50" });
    const res = await guest.request("GET", "/api/collections/posts/records?" + query);
    assert.equal(res.status, 200);
    const ids = res.body.items.map((row) => row.id);
    for (const row of [titleHit, excerptHit, tagHit]) {
      assert.ok(ids.includes(row.id), "已发布命中项应在搜索结果里");
    }
    assert.ok(!ids.includes(draft.id), "草稿不应进搜索结果");
    for (const row of [titleHit, excerptHit, tagHit]) await superuser.remove("posts", row.id);
    await superuser.remove("posts", draft.id);
  });

  await t.test("小乐额度账本同时记个人行与全局哨兵行", async () => {
    const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const consumed = await alice.request("POST", "/api/lemo/agent/usage", {
      action: "consume", requestId: "integ-consume-0001",
    });
    assert.equal(consumed.status, 200);
    assert.equal(consumed.body.remaining, 19, "默认每人 20 次，首次应剩 19");

    const rows = await superuser.list("agent_usage_daily", `date = "${today}"`);
    const mine = rows.find((row) => row.ownerId === idOf(alice));
    const globalRow = rows.find((row) => row.ownerId === "_global");
    assert.equal(mine.requestCount, 1);
    assert.equal(globalRow.requestCount, 1, "全局额度不再扫全表求和，靠哨兵行自增");

    const sent = await alice.request("POST", "/api/lemo/agent/usage", {
      action: "tokens", requestId: "integ-consume-0001", input: 30, output: 12,
    });
    assert.equal(sent.status, 200);
    await alice.request("POST", "/api/lemo/agent/usage", {
      action: "consume", requestId: "integ-consume-0002",
    });
    await alice.request("POST", "/api/lemo/agent/usage", {
      action: "tokens", requestId: "integ-consume-0002",
      input: 50, output: 0, status: "error", firstTokenMs: 1500,
    });
    const after = await superuser.list("agent_usage_daily", `date = "${today}"`);
    assert.equal(after.find((row) => row.ownerId === idOf(alice)).tokenUsage, 92);
    assert.equal(after.find((row) => row.ownerId === "_global").tokenUsage, 92, "全局行同步记 token");
    for (const row of after) {
      assert.equal(row.errorCount, 1, `${row.ownerId} 的错误计数`);
      assert.equal(row.abortedCount, 0);
      assert.equal(row.firstTokenMsSum, 1500, "首 token 用时按累加存");
    }

    for (const row of after) await superuser.remove("agent_usage_daily", row.id);
    for (const row of await superuser.list("agent_usage_requests", "")) {
      await superuser.remove("agent_usage_requests", row.id);
    }
  });

  await t.test("小乐额度：并发 consume 与重复结算只记一次（请求级幂等）", async () => {
    const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const rid = "integ-conc-" + randomBytes(6).toString("hex");
    const bobId = idOf(bob);

    /* 并发 8 次同 requestId：只能有一次真正扣减 */
    const consumed = await Promise.all(
      Array.from({ length: 8 }, () =>
        bob.request("POST", "/api/lemo/agent/usage", { action: "consume", requestId: rid })),
    );
    assert.equal(consumed.filter((r) => r.status === 200).length, 8, JSON.stringify(consumed.map((r) => r.status)));
    assert.equal(consumed.filter((r) => r.body.duplicate === true).length, 7, "只有一个赢家，其余返回 duplicate");

    const dailyAfterConsume = await superuser.list("agent_usage_daily", `date = "${today}"`);
    assert.equal(dailyAfterConsume.find((row) => row.ownerId === bobId).requestCount, 1);
    assert.equal(dailyAfterConsume.find((row) => row.ownerId === "_global").requestCount, 1);
    const reqRows = await superuser.list("agent_usage_requests", `requestId = "${rid}"`);
    assert.equal(reqRows.length, 1, "UNIQUE(ownerId,requestId) 只留一行");

    /* 并发 2 次同 requestId 结算：token 只加一次 */
    const settled = await Promise.all([
      bob.request("POST", "/api/lemo/agent/usage", { action: "tokens", requestId: rid, input: 10, output: 5 }),
      bob.request("POST", "/api/lemo/agent/usage", { action: "tokens", requestId: rid, input: 10, output: 5 }),
    ]);
    assert.equal(settled.filter((r) => r.status === 200).length, 2, JSON.stringify(settled.map((r) => r.body)));
    assert.equal(settled.filter((r) => r.body.duplicate === true).length, 1, "结算同样只有一个赢家");

    const dailyAfterSettle = await superuser.list("agent_usage_daily", `date = "${today}"`);
    assert.equal(dailyAfterSettle.find((row) => row.ownerId === bobId).tokenUsage, 15, "token 不得重复记账");
    assert.equal(dailyAfterSettle.find((row) => row.ownerId === "_global").tokenUsage, 15);

    /* 幂等行已 settled；再次 consume 原样返回首次结论 */
    const replay = await bob.request("POST", "/api/lemo/agent/usage", { action: "consume", requestId: rid });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.duplicate, true);
    assert.equal(replay.body.remaining, 19);

    /* 故障注入：请求行被删后再结算 → 400，不写日账本 */
    const before = dailyAfterSettle.find((row) => row.ownerId === bobId).tokenUsage;
    await superuser.remove("agent_usage_requests", reqRows[0].id);
    const orphan = await bob.request("POST", "/api/lemo/agent/usage", {
      action: "tokens", requestId: rid, input: 99, output: 99,
    });
    rejected(orphan, 400);
    const dailyFinal = await superuser.list("agent_usage_daily", `date = "${today}"`);
    assert.equal(dailyFinal.find((row) => row.ownerId === bobId).tokenUsage, before, "孤立结算不得改日账本");

    for (const row of dailyFinal) await superuser.remove("agent_usage_daily", row.id);
    for (const row of await superuser.list("agent_usage_requests", "")) {
      await superuser.remove("agent_usage_requests", row.id);
    }
  });

  await t.test("私信列表只聚合当事人可见的消息，未读与顶栏口径一致", async () => {
    const endpoint = "/api/lemo/messages/conversations";
    const aid = idOf(alice), bid = idOf(bob), cid = idOf(author);
    const send = (actor, recipientId, text) =>
      actor.create("private_messages", { senderId: idOf(actor), recipientId, text });
    const first = await send(bob, aid, "第一条未读");
    const hidden = await send(bob, aid, "仅接收方隐藏的私信");
    const outgoing = await send(alice, bid, "最近一条发出的消息");
    const unrelated = await send(bob, cid, "无关会话");
    const read = await send(author, aid, "阅读后归零的消息");
    await superuser.update("private_messages", hidden.id, { deletedForRecipient: true });

    rejected(await guest.request("GET", endpoint), 401);
    const result = await alice.request("GET", endpoint + "?ownerId=" + cid);
    assert.equal(result.status, 200);
    const byPeer = new Map(result.body.items.map((row) => [row.peerId, row]));
    assert.equal(byPeer.size, 2);
    assert.equal(byPeer.get(bid).lastMessageId, outgoing.id);
    assert.equal(byPeer.get(bid).unread, 1);
    assert.equal(byPeer.get(cid).unread, 1);
    assert.equal(result.body.items.reduce((total, row) => total + row.unread, 0),
      (await alice.list("private_messages", `recipientId="${aid}" && read=false && deletedForRecipient=false`)).length);
    assert.ok(!JSON.stringify(result.body).includes(unrelated.text));
    assert.ok(!JSON.stringify(result.body).includes(hidden.text));
    assert.equal((await alice.request("POST", "/api/lemo/messages/read", { peerId: cid })).status, 200);
    const refreshed = await alice.request("GET", endpoint);
    assert.equal(refreshed.body.items.find((row) => row.peerId === cid).unread, 0);
    rejected(await alice.request("GET", endpoint + "?id=" + outgoing.id), 400);

    for (const message of [first, hidden, outgoing, unrelated, read]) {
      await superuser.remove("private_messages", message.id);
    }
  });

  await t.test("私信发送路由：封禁旧 token 与敏感词都被拦（V3.1.1）", async () => {
    /* 这条路由用 e.app.save 直写，不经过 onRecordCreateRequest —— 只有真 PB 才能证明
       路由内的自校确实生效（离线 harness 只能证明"调用了检查"）。 */
    const created = [];
    const send = (actor, text) =>
      actor.request("POST", "/api/lemo/messages/send", { recipientId: idOf(bob), text });

    const normal = await send(alice, "正常私信-集成");
    assert.equal(normal.status, 200, JSON.stringify(normal.body));
    created.push(normal.body.message.id);

    const word = await superuser.create("sensitive_words", { word: "整合违规词", category: "other" });
    try {
      const hit = await send(alice, "这里含整合违规词");
      rejected(hit, 400);
      assert.ok(String(hit.body.error).includes("违规词"), JSON.stringify(hit.body));
    } finally {
      await superuser.remove("sensitive_words", word.id);
    }

    /* 用独立账号验证封禁，避免污染 alice 后续共用 token（R-05 第二轮）。 */
    const banActor = await account("integration_msg_ban");
    await superuser.update("users", idOf(banActor), { isBanned: true, bannedUntil: "2099-12-31 23:59:59" });
    try {
      const banned = await send(banActor, "封禁后仍尝试发送");
      rejected(banned, 401);
    } finally {
      await superuser.update("users", idOf(banActor), { isBanned: false });
    }

    const banActorAfterUnban = await guest.signIn("users", "integration_msg_ban", password);
    const after = await send(banActorAfterUnban, "解封后-集成");
    assert.equal(after.status, 200, JSON.stringify(after.body));
    created.push(after.body.message.id);
    for (const id of created) await superuser.remove("private_messages", id);
  });

  await t.test("封禁触发器：超管直接 PATCH 原子轮换 tokenKey/处罚/延长/解封", async () => {
    const user = await account("int_ban_atomic");
    const uid = idOf(user);
    const firstToken = user.token;

    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2030-01-01 00:00:00" });
    const refresh = await fetch(baseUrl + "/api/collections/users/auth-refresh", {
      method: "POST",
      headers: { Authorization: firstToken },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(refresh.status, 401, "封禁必须在同一事务轮换 tokenKey，旧 JWT 立即失效");

    /* 数据库 INSERT 触发器覆盖超管/内部写入：给封禁用户建内容必须被 SQLite 拒绝。 */
    const blockedPost = await superuser.tryCreate("posts", {
      legacyId: "integration_ban_block_" + randomBytes(3).toString("hex"),
      authorId: uid, title: "封禁期内容", kind: "text", status: "published",
    });
    rejected(blockedPost, 400, 500);

    let sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions.length, 1, "首次封禁只写一条 active 处罚");
    assert.equal(sanctions[0].active, true);
    assert.equal(sanctions[0].until, "2030-01-01 00:00:00.000Z");

    /* 重复封禁（同值）不产生第二条；延长封禁更新同一条 until。 */
    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2030-01-01 00:00:00" });
    sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions.length, 1, "重复封禁不得重复派生处罚");
    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2031-01-01 00:00:00" });
    sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions.length, 1, "延长封禁更新同一条处罚");
    assert.equal(sanctions[0].until, "2031-01-01 00:00:00.000Z");

    await superuser.update("users", uid, { isBanned: false });
    sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions[0].active, false, "解封关闭处罚不改历史");

    const relogin = await guest.signIn("users", "int_ban_atomic", password);
    assert.ok(relogin.token, "解封后必须能重新登录");
  });

  await t.test("管理员 set-user-flag 路由封禁同样触发原子副作用", async () => {
    const user = await account("int_ban_route");
    const uid = idOf(user);
    const res = await admin.request("POST", "/api/lemo/set-user-flag", {
      id: uid, patch: { isBanned: true, bannedUntil: "2032-01-01 00:00:00" },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions.length, 1);
    assert.equal(sanctions[0].active, true);
    const refresh = await fetch(baseUrl + "/api/collections/users/auth-refresh", {
      method: "POST", headers: { Authorization: user.token }, signal: AbortSignal.timeout(5000),
    });
    assert.equal(refresh.status, 401, "管理员路由封禁也必须轮换 tokenKey");
    await superuser.update("users", uid, { isBanned: false });
  });

  await t.test("临时封禁到期：解封不再轮换 tokenKey，新登录会话保持有效", async () => {
    const user = await account("int_ban_expiry");
    const uid = idOf(user);
    /* 已经是过去时间 = 到期封禁；authRule 立即允许登录，但行仍 isBanned=1。 */
    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2020-01-01 00:00:00" });
    const relogin = await guest.signIn("users", "int_ban_expiry", password);
    assert.ok(relogin.token, "到期后必须能重新登录");

    const sweep = await admin.request("POST", "/api/lemo/sanctions/sweep");
    assert.equal(sweep.status, 200, JSON.stringify(sweep.body));
    assert.ok(sweep.body.unbanned >= 1, JSON.stringify(sweep.body));
    const row = await superuser.get("users", uid);
    assert.equal(row.isBanned, false, "补扫后 isBanned 必须清掉");

    /* 关键回归：补扫不得再轮换 tokenKey，否则刚登录的会话会被踢。 */
    const refresh = await fetch(baseUrl + "/api/collections/users/auth-refresh", {
      method: "POST", headers: { Authorization: relogin.token }, signal: AbortSignal.timeout(5000),
    });
    assert.equal(refresh.status, 200, "到期补扫后新登录 token 必须仍有效");
    const sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions[0].active, false, "到期处罚必须关闭");
  });

  await t.test("未到期封禁不被补扫放行；改为到期后可解封", async () => {
    const user = await account("int_ban_future");
    const uid = idOf(user);
    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2099-01-01 00:00:00" });
    const first = await admin.request("POST", "/api/lemo/sanctions/sweep");
    assert.equal(first.status, 200);
    assert.equal((await superuser.get("users", uid)).isBanned, true, "未到期不得解封");
    const blockedLogin = await fetch(baseUrl + "/api/collections/users/auth-with-password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: "int_ban_future", password }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(blockedLogin.status, 403, "未到期封禁必须拒绝登录");

    await superuser.update("users", uid, { bannedUntil: "2020-01-01 00:00:00" });
    const second = await admin.request("POST", "/api/lemo/sanctions/sweep");
    assert.equal(second.status, 200);
    const relogin = await guest.signIn("users", "int_ban_future", password);
    assert.ok(relogin.token, "改为到期后必须能登录");
  });

  await t.test("删除临时封禁账号后，处罚仍按到期时间关闭", async () => {
    const user = await account("int_ban_del_exp");
    const uid = idOf(user);
    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2020-01-01 00:00:00" });
    await superuser.remove("users", uid);
    let sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions.length, 1);
    assert.equal(sanctions[0].active, true, "删号后处罚先保留");

    const sweep = await admin.request("POST", "/api/lemo/sanctions/sweep");
    assert.equal(sweep.status, 200, JSON.stringify(sweep.body));
    assert.ok(sweep.body.closed >= 1, JSON.stringify(sweep.body));
    sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions[0].active, false, "用户已删除也必须关闭到期处罚");
  });

  await t.test("封禁记录与账号注销分离：删号不抹处罚，同 handle 不能复活", async () => {
    const user = await account("int_ban_deleted");
    const uid = idOf(user);
    await superuser.update("users", uid, { isBanned: true, bannedUntil: "2099-12-31 23:59:59" });
    await superuser.remove("users", uid);
    const sanctions = await superuser.list("user_sanctions", `userId="${uid}"`);
    assert.equal(sanctions.length, 1, "账号删除后处罚记录必须保留");
    assert.equal(sanctions[0].active, true);
    const revive = await guest.tryCreate("users", {
      handle: "int_ban_deleted", name: "复活", password, passwordConfirm: password,
    });
    rejected(revive, 400);
  });

  await t.test("会话分页以会话为单位，翻页不会重新累加未读", async () => {
    const endpoint = "/api/lemo/messages/conversations";
    const ownerId = idOf(admin);
    const rows = [];
    for (let i = 0; i < 32; i += 1) {
      const senderId = "inbox_peer_" + i;
      rows.push(await superuser.create("private_messages", { senderId, recipientId: ownerId, text: "会话样例" }));
    }
    rows.push(await superuser.create("private_messages", {
      senderId: rows[0].senderId, recipientId: ownerId, text: "同一个会话的新消息",
    }));
    const first = await admin.request("GET", endpoint);
    assert.equal(first.status, 200);
    assert.equal(first.body.items.length, 30);
    assert.equal(first.body.hasMore, true);
    const tail = first.body.items.at(-1);
    const query = new URLSearchParams({ time: tail.lastTime, id: tail.lastMessageId });
    const second = await admin.request("GET", endpoint + "?" + query);
    assert.equal(second.status, 200);
    assert.equal(second.body.items.length, 2);
    assert.equal(second.body.hasMore, false);
    const combined = [...first.body.items, ...second.body.items];
    assert.equal(new Set(combined.map((row) => row.peerId)).size, 32);
    assert.equal(combined.reduce((total, row) => total + row.unread, 0), 33);
    for (const row of rows) await superuser.remove("private_messages", row.id);
  });

  await t.test("举报记录只对本人可读，其他账号查不到，也不返回内部审核字段", async () => {
    /* 与 src/lib/api/reports.ts getMyReportsStrict 同口径：
       listRule 只放行 reporterId=@request.auth.id；handlerId 等内部字段不给前端。 */
    const aid = idOf(alice);
    const mine = await alice.create("reports", {
      targetKind: "post", targetId: "report-fixture-post", postId: "report-fixture-post",
      reason: "abuse", detail: "夹具说明", reporterId: aid, status: "pending",
    });

    const aliceList = await alice.request(
      "GET",
      `/api/collections/reports/records?filter=${encodeURIComponent(`reporterId="${aid}"`)}&perPage=50`
    );
    assert.equal(aliceList.status, 200);
    assert.ok(aliceList.body.items.some((row) => row.id === mine.id), "本人应能读到自己的举报");

    const bobList = await bob.request(
      "GET",
      `/api/collections/reports/records?filter=${encodeURIComponent(`reporterId="${aid}"`)}&perPage=50`
    );
    assert.equal(bobList.status, 200);
    assert.deepEqual(bobList.body.items, [], "其他账号不应读到别人的举报记录");

    /* 举报记录不可由举报人删除（deleteRule 仅超管）→ 清理走超管夹具 */
    await superuser.remove("reports", mine.id);
  });

  await t.test("黑名单列表只返回本人发起的拉黑，被拉黑方查不到对方记录", async () => {
    /* 与 src/lib/api/messages.ts getMyBlocksStrict 同口径：
       list 规则只放行本人发起的行（blockerId=@request.auth.id），
       被拉黑方查同一集合得 200-空（反枚举：不能预查谁拉黑了自己）。 */
    const aid = idOf(alice);
    const bid = idOf(bob);
    const mine = await alice.create("user_blocks", { blockerId: aid, blockedId: bid });

    const aliceList = await alice.request(
      "GET",
      `/api/collections/user_blocks/records?filter=${encodeURIComponent(`blockerId="${aid}"`)}&perPage=50`
    );
    assert.equal(aliceList.status, 200);
    assert.ok(aliceList.body.items.some((row) => row.id === mine.id), "本人应能看到自己发起的拉黑");

    const bobList = await bob.request(
      "GET",
      `/api/collections/user_blocks/records?filter=${encodeURIComponent(`blockerId="${aid}"`)}&perPage=50`
    );
    assert.equal(bobList.status, 200);
    assert.deepEqual(bobList.body.items, [], "被拉黑方不应看到对方的拉黑记录");

    /* 解除 = 删除本行；重复删除按 PB 语义返回 404（前端幂等处理，不当作失败数据） */
    await alice.remove("user_blocks", mine.id);
    const afterList = await alice.request(
      "GET",
      `/api/collections/user_blocks/records?filter=${encodeURIComponent(`blockerId="${aid}"`)}&perPage=50`
    );
    assert.ok(!afterList.body.items.some((row) => row.id === mine.id), "解除后该行不应再出现");
  });

  await t.test("个人关注目录按会话隔离，过滤本人拉黑与注销账号，不暴露对方拉黑", async () => {
    const endpoint = "/api/lemo/my-follows";
    const aid = idOf(alice);
    const bid = idOf(bob);
    const authorId = idOf(author);
    const outgoing = await alice.create("follows", { ownerId: aid, targetId: bid });
    const incoming = await bob.create("follows", { ownerId: bid, targetId: aid });
    const authorFollow = await author.create("follows", { ownerId: authorId, targetId: aid });
    const orphan = await superuser.create("follows", { ownerId: aid, targetId: "deleteduser0000" });

    const directoryIds = ({ following, followers }) => ({
      following: following.map(({ id }) => id),
      followers: followers.map(({ id }) => id),
    });
    rejected(await guest.request("GET", endpoint), 401);
    const aliceLists = await alice.request("GET", endpoint + "?userId=" + bid);
    assert.equal(aliceLists.status, 200);
    assert.deepEqual(directoryIds(aliceLists.body).following, [bid]);
    assert.deepEqual(directoryIds(aliceLists.body).followers.sort(), [authorId, bid].sort());
    assert.deepEqual(Object.keys(aliceLists.body.following[0]).sort(),
      ["avatar", "avatarStyle", "bio", "collectionName", "handle", "id", "name", "official"]);
    const bobLists = await bob.request("GET", endpoint + "?userId=" + aid);
    assert.deepEqual(directoryIds(bobLists.body), { following: [aid], followers: [aid] });

    const blockedBy = await bob.create("user_blocks", { blockerId: bid, blockedId: aid });
    const blockedOut = await alice.create("user_blocks", { blockerId: aid, blockedId: authorId });
    assert.deepEqual(directoryIds((await alice.request("GET", endpoint)).body), { following: [bid], followers: [bid] });
    assert.deepEqual((await bob.request("GET", endpoint)).body, { following: [], followers: [] });

    await alice.remove("follows", outgoing.id);
    const writes = await Promise.all([
      alice.tryCreate("follows", { ownerId: aid, targetId: bid }),
      alice.tryCreate("follows", { ownerId: aid, targetId: bid }),
    ]);
    assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 400]);
    duplicate(writes.find(({ status }) => status === 400));
    const refollowed = writes.find(({ status }) => status === 200).body;
    rejected(await alice.tryCreate("follows", { ownerId: aid, targetId: authorId }), 400);
    rejected(await alice.tryCreate("follows", { ownerId: aid, targetId: aid }), 400);
    await alice.remove("follows", refollowed.id);
    assert.equal((await guest.list("follows", scope("ownerId", bid))).some((row) => row.id === incoming.id), true);
    await bob.remove("user_blocks", blockedBy.id);
    await alice.remove("user_blocks", blockedOut.id);
    await bob.remove("follows", incoming.id);
    await author.remove("follows", authorFollow.id);
    await superuser.remove("follows", orphan.id);
  });

  await t.test("创作者趋势按 UTC 日与总览对账，读取受作者身份约束", async () => {
    const active = await newPart({ title: "趋势样本" });
    const transferred = await newPart({ title: "旧作者作品" });
    const path = "/api/lemo/mod-stats";
    const addDay = (partId, authorId, dayKey, kind, persons, total) =>
      superuser.create("mod_event_days", { partId, authorId, dayKey, kind, persons, total });
    const me = idOf(author);
    await Promise.all([
      addDay(active.id, me, "2026-11-01", "jump", 2, 5),
      addDay(active.id, me, "2026-11-10", "jump", 3, 7),
      addDay(active.id, me, "2026-11-10", "experience_open", 1, 2),
      addDay(transferred.id, me, "2026-11-10", "jump", 1, 3),
    ]);
    await superuser.update(parts, transferred.id, { authorId: idOf(alice), title: "转让后的私有标题", status: "draft" });
    await addDay(transferred.id, idOf(alice), "2026-11-11", "jump", 4, 8);
    rejected(await guest.request("POST", path, {}), 401);
    rejected(await alice.request("POST", path, { authorId: me }), 403);
    const period = { from: "2026-11-10", to: "2026-11-11" };
    const response = await author.request("POST", path, period);
    assert.equal(response.status, 200);
    assert.equal(response.body.earliestDay, "2026-11-01");
    assert.deepEqual(response.body.daily, [{ dayKey: "2026-11-10", kinds: {
      jump: { persons: 4, total: 10 }, experience_open: { persons: 1, total: 2 },
    } }]);
    assert.deepEqual(response.body.kinds.jump, { persons: 4, total: 10 });
    assert.equal(response.body.parts.find((row) => row.partId === transferred.id)?.title, "（历史作品）");
    const all = await author.request("POST", path, {});
    assert.deepEqual(all.body.kinds.jump, { persons: 6, total: 15 });
    assert.deepEqual(all.body.daily.map((row) => row.dayKey), ["2026-11-01", "2026-11-10"]);

    const livePart = await newPart({ title: "实时去重样本" });
    const event = { partId: livePart.id, kind: "jump", link: "https://example.invalid/shop" };
    const first = await guest.request("POST", "/api/lemo/mod-events", event);
    const repeated = await guest.request("POST", "/api/lemo/mod-events", event);
    assert.deepEqual(first.body, { ok: true, deduped: false });
    assert.deepEqual(repeated.body, { ok: true, deduped: true });
    const liveStats = await author.request("POST", path, { partId: livePart.id });
    assert.deepEqual(liveStats.body.kinds.jump, { persons: 1, total: 2 });
    assert.deepEqual(liveStats.body.daily[0].kinds.jump, liveStats.body.kinds.jump);

    const sameOwner = await author.request("POST", "/api/lemo/mod-events", event);
    assert.deepEqual(sameOwner.body, { ok: true, deduped: true, persons: 1, total: 3 });
    await superuser.update(parts, livePart.id, { authorId: idOf(alice) });
    const newOwner = await alice.request("POST", "/api/lemo/mod-events", event);
    assert.equal(newOwner.status, 200);
    assert.deepEqual(newOwner.body, { ok: true, deduped: true }, "作品转让后应隐藏同日旧作者的精确计数");
  });

  await t.test("纯图文改件存图后上架，只关联作者本人的店铺", async () => {
    const mine = await superuser.create("shops", { ownerId: idOf(alice), platform: "other", url: "https://example.invalid/my-shop" });
    const other = await superuser.create("shops", { ownerId: idOf(bob), platform: "other", url: "https://example.invalid/other-shop" });
    const data = { title: "图文改件", license: "online", status: "draft" };
    rejected(await alice.tryCreate(parts, { ...data, status: "published" }), 400);
    rejected(await alice.tryCreate(parts, { ...data, status: "published", glbKey: `mod-parts/${idOf(alice)}/unreserved.glb` }), 400);
    rejected(await alice.tryCreate(parts, { ...data, shopIds: [other.id] }), 400);
    const draft = await alice.create(parts, { ...data, shopIds: [mine.id] });
    rejected(await alice.tryUpdate(parts, draft.id, { glbKey: `mod-parts/${idOf(alice)}/unreserved.glb` }), 400);
    rejected(await guest.tryGet(parts, draft.id), 404);
    rejected(await alice.tryUpdate(parts, draft.id, { status: "published" }), 400);
    rejected(await alice.tryUpdate(parts, draft.id, { shopIds: [other.id] }), 400);
    const image = new FormData();
    image.set("rev", String(draft.rev));
    image.set("effectPhotos", new Blob([photoBytes], { type: "image/png" }), "sample.png");
    const savedImage = await alice.update(parts, draft.id, image);
    const stalePhotoEdit = new FormData();
    stalePhotoEdit.set("rev", String(draft.rev));
    stalePhotoEdit.set("effectPhotos", new Blob([photoBytes], { type: "image/png" }), "stale.png");
    rejected(await alice.tryUpdate(parts, draft.id, stalePhotoEdit), 400);
    assert.deepEqual((await alice.get(parts, draft.id)).effectPhotos, savedImage.effectPhotos);
    const published = await alice.update(parts, draft.id, { status: "published" });
    assert.equal(published.glbKey, "");
    const visible = await guest.get(parts, draft.id);
    assert.equal(visible.effectPhotos.length, 1);
    assert.deepEqual(visible.shopIds, [mine.id]);
    rejected(await alice.tryUpdate(parts, draft.id, { effectPhotos: null }), 400);
    await superuser.update("shops", mine.id, { ownerId: idOf(bob) });
    const afterTransfer = await alice.update(parts, draft.id, { title: "店铺转让后可继续编辑" });
    assert.deepEqual(afterTransfer.shopIds, []);
    assert.ok(afterTransfer.rev > published.rev + 1);
  });

  await t.test("R-14：店铺外链协议校验与改链待复核（真实 PB）", async () => {
    const base = { ownerId: idOf(alice), platform: "other", url: "https://example.invalid/shop-ok", label: "协议店" };
    const created = await alice.create("shops", base);
    assert.equal(created.needsReview, true, "新建店铺外链默认待复核");
    assert.equal(created.status, "active");

    /* 非法协议/形态一律 400（create 与 update 同口径），且不落库 */
    const bad = [
      "javascript:alert(document.cookie)",
      "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
      "https:///evil",
      "https://user:pass@example.invalid/x",
      "https://example.invalid\\@evil.invalid",
      "http://example.invalid/x",
      "example.invalid/x",
      "",
    ];
    for (const url of bad) {
      rejected(await alice.tryCreate("shops", { ...base, url }), 400);
      rejected(await alice.tryUpdate("shops", created.id, { url }), 400);
    }
    assert.equal((await superuser.get("shops", created.id)).url, base.url, "非法链不得落库");

    /* 合法改链 → 回到待复核（消费端不再渲染可点击外链） */
    const changed = await alice.update("shops", created.id, { url: "https://example.invalid/shop-new" });
    assert.equal(changed.url, "https://example.invalid/shop-new");
    assert.equal(changed.needsReview, true);

    /* 不改 url 的普通编辑不误伤；店主自清复核位无效（复核位只由服务端写） */
    const labelOnly = await alice.update("shops", created.id, { label: "改名", needsReview: false });
    assert.equal(labelOnly.label, "改名");
    assert.equal(labelOnly.needsReview, true, "店主不得自行清除待复核");

    /* 管理员核准 → 可点击展示；管理员改链=已复核 */
    const approved = await admin.update("shops", created.id, { needsReview: false });
    assert.equal(approved.needsReview, false);
    const adminChanged = await admin.update("shops", created.id, { url: "https://example.invalid/shop-admin" });
    assert.equal(adminChanged.needsReview, false);
    const relabel = await alice.update("shops", created.id, { label: "再改名" });
    assert.equal(relabel.needsReview, false, "已复核店铺的普通编辑不改复核位");
  });

  await t.test("/me/shops：店主删除自己的店铺，关联作品自动解除", async () => {
    const shop = await alice.create("shops", {
      ownerId: idOf(alice), platform: "other", url: "https://example.invalid/delete-me", label: "待删店",
    });
    const draft = await alice.create(parts, { title: "删店关联", license: "online", status: "draft", shopIds: [shop.id] });
    assert.deepEqual(draft.shopIds, [shop.id]);

    /* 非本人删除 → 404（deleteRule 只放行 ownerId=本人，且不泄露存在性） */
    rejected(await bob.tryRemove("shops", shop.id), 404);
    assert.equal((await superuser.get("shops", shop.id)).id, shop.id, "他人删除不得生效");

    await alice.remove("shops", shop.id);
    rejected(await superuser.tryGet("shops", shop.id), 404);
    /* PB 删除记录会摘除 relation 引用：作品 shopIds 不残留已删店铺 */
    const after = await alice.get(parts, draft.id);
    assert.deepEqual(after.shopIds ?? [], []);
    await alice.remove(parts, draft.id);
  });

  await t.test("作品单挂商品链接：https 白名单，保存后立即可点（无复核位）", async () => {
    const base = { title: "单挂链接作品", license: "online", status: "draft" };
    const withLink = await alice.create(parts, {
      ...base, buyUrl: " https://example.invalid/item/1 ", buyLabel: " 淘宝现货 ",
    });
    assert.equal(withLink.buyUrl, "https://example.invalid/item/1", "链接应 trim 后落库");
    assert.equal(withLink.buyLabel, "淘宝现货");
    assert.ok(!("buyNeedsReview" in withLink), "立即可点：不应再有复核位列");

    for (const buyUrl of [
      "javascript:alert(document.cookie)",
      "http://example.invalid/item",
      "https://user:pass@example.invalid/item",
      "https://example.invalid\\@evil.invalid",
      "https:///item",
    ]) {
      rejected(await alice.tryCreate(parts, { ...base, title: "坏链作品", buyUrl }), 400);
      rejected(await alice.tryUpdate(parts, withLink.id, { buyUrl }), 400);
    }
    assert.equal((await superuser.get(parts, withLink.id)).buyUrl, "https://example.invalid/item/1");

    /* 作者改链合法即放行（详情页直接渲染），清空也放行 */
    const changed = await alice.update(parts, withLink.id, { buyUrl: "https://example.invalid/item/2" });
    assert.equal(changed.buyUrl, "https://example.invalid/item/2");
    const cleared = await alice.update(parts, withLink.id, { buyUrl: "" });
    assert.equal(cleared.buyUrl, "");

    await alice.remove(parts, withLink.id);
  });

  await t.test("补传票据保留原作品 ID，并在投稿已满时绑定到指定作品", async () => {
    const data = { title: "待补文件", license: "online", status: "draft" };
    const target = await bob.create(parts, data);
    const other = await bob.create(parts, data);
    for (let index = 2; index < 19; index++) await bob.create(parts, data);
    const finalSlot = await Promise.all(Array.from({ length: 12 }, () => bob.tryCreate(parts, data)));
    assert.equal(finalSlot.filter(({ status }) => status === 200).length, 1);
    assert.ok(finalSlot.every(({ status }) => status === 200 || status === 400));
    const reservation = { ownerId: idOf(bob), bytes: 1024, ext: "glb" };
    rejected(await bob.tryCreate("upload_reservations", reservation), 400);
    rejected(await alice.tryCreate("upload_reservations", {
      ...reservation, ownerId: idOf(alice), targetPartId: target.id,
    }), 400);
    const ticket = await bob.create("upload_reservations", { ...reservation, targetPartId: target.id });
    const key = "mod-parts/" + idOf(bob) + "/ticket-" + ticket.id + ".glb";
    rejected(await bob.tryUpdate(parts, other.id, { glbKey: key }), 400);
    const updated = await bob.update(parts, target.id, { glbKey: key, rev: target.rev });
    assert.equal(updated.id, target.id);
    assert.equal(updated.status, "draft");
    assert.equal(updated.glbKey, key);
    const jobs = await superuser.list("upload_jobs", scope("partId", target.id));
    assert.deepEqual(jobs.map((row) => row.inputKey), [key]);
  });

  await t.test("作者可编辑作品内容，计数和归属由服务端持有", async () => {
    const part = await newPart({
      authorId: idOf(bob), likeCount: 11, favoriteCount: 12, commentCount: 13,
      processedKey: "test-only.glb", pieceCount: 14,
    });
    assert.equal(part.authorId, idOf(author));
    rejected(await bob.tryUpdate(parts, part.id, { title: "他人编辑" }), 404);
    rejected(await bob.tryRemove(parts, part.id), 404);
    const updated = await author.update(parts, part.id, {
      title: "作者可编辑", authorId: idOf(bob), likeCount: 21, favoriteCount: 22, commentCount: 23,
      processedKey: "test-only.glb", pieceCount: 24,
    });
    assert.equal(updated.title, "作者可编辑");
    const persisted = await guest.get(parts, part.id);
    assert.equal(persisted.authorId, idOf(author));
    assert.equal(persisted.likeCount, 0);
    assert.equal(persisted.favoriteCount, 0);
    assert.equal(persisted.commentCount, 0);
    assert.equal(persisted.processedKey, "");
    assert.equal(persisted.pieceCount, 0);
  });

  await t.test("R-20/R-21：帖子排序时间与广告标识由服务端裁定（真实 PB）", async () => {
    /* 排序键 time/lastReplyTime 是列表 SORT_MAP 的列，isAd/adLabel 影响论坛流过滤与
       「广告/赞助」徽标——普通作者自带 2099 年 = 置顶刷量，自带 isAd = 伪装官方广告。 */
    const forged = "2099-01-01T00:00:00.000Z";
    const created = await author.create("posts", {
      legacyId: `integration_post_forge_${++sequence}`,
      authorId: idOf(author),
      title: "伪造排序",
      kind: "text",
      status: "published",
      time: forged,
      lastReplyTime: forged,
      isAd: true,
      adLabel: "广告",
    });
    assert.notEqual(created.time, forged, "create 必须覆盖客户端自带的排序时间");
    assert.notEqual(created.lastReplyTime, forged);
    const createdTime = Date.parse(created.time);
    assert.ok(Number.isFinite(createdTime), "time 必须是可解析时间");
    assert.ok(Math.abs(createdTime - Date.now()) < 120_000, "time 应落成服务端当前时刻");
    assert.equal(created.isAd, false, "普通作者不得自封广告帖");
    assert.equal(created.adLabel, "");

    /* 作者 PATCH：改值续行静默回滚——请求 200、标题照常生效、排序键与广告位回原值 */
    const patched = await author.update("posts", created.id, {
      title: "伪造排序-改标题",
      time: forged,
      lastReplyTime: forged,
      isAd: true,
      adLabel: "赞助",
    });
    assert.equal(patched.title, "伪造排序-改标题");
    assert.equal(patched.time, created.time);
    assert.equal(patched.lastReplyTime, created.lastReplyTime);
    assert.equal(patched.isAd, false);
    assert.equal(patched.adLabel, "");

    /* 未自带 time 的普通创建同样落服务端时刻（不因缺列变空串） */
    const plain = await newPost();
    assert.ok(Number.isFinite(Date.parse(plain.time)), "未带 time 的创建也应落服务端时刻");
    assert.equal(plain.isAd, false);
    assert.equal(plain.adLabel, "");
    await superuser.remove("posts", plain.id);

    /* 管理员保留广告标识（运营造官方广告位） */
    const official = await admin.create("posts", {
      legacyId: `integration_post_ad_${++sequence}`,
      authorId: idOf(admin),
      title: "官方广告位",
      kind: "text",
      status: "published",
      time: forged,
      isAd: true,
      adLabel: "广告",
    });
    assert.equal(official.isAd, true);
    assert.equal(official.adLabel, "广告");
    assert.equal(official.time, forged, "管理员直造保留给定时间（种子/档期需要）");
    await superuser.remove("posts", official.id);
  });

  await t.test("模型讨论隔离楼层、互动和级联删除", async () => {
    const kit = await superuser.create("kits", { name: "讨论测试模型" });
    const part = await newPart();
    const root = await alice.create(comments, commentData(alice, kit.id, "kit"));
    assert.equal((await guest.get(comments, root.id)).targetType, "kit");
    rejected(await bob.tryCreate(comments, commentData(bob, part.id, "kit")), 400);
    rejected(await bob.tryCreate(comments, commentData(bob, part.id, "mod_part", { parentId: root.legacyId })), 400);
    const reply = await bob.create(comments, commentData(bob, kit.id, "kit", { parentId: root.legacyId }));
    assert.deepEqual((await notifsFor(alice, kit.id)).map(row => row.targetType), ["kit"]);
    const reaction = await alice.create("comment_reactions", {
      ownerId: idOf(alice), postId: kit.id, commentId: reply.legacyId, emoji: "",
    });
    const path = "/api/lemo/comment-engagement?postId=" + kit.id;
    assert.equal((await guest.request("GET", path)).body.counts[reply.legacyId].likes, 1);
    assert.equal((await guest.get("comment_reactions", reaction.id)).id, reaction.id);
    await alice.remove(comments, root.id);
    rejected(await superuser.tryGet(comments, reply.id), 404);
    rejected(await superuser.tryGet("comment_reactions", reaction.id), 404);
    const last = await alice.create(comments, commentData(alice, kit.id, "kit"));
    await superuser.remove("kits", kit.id);
    rejected(await superuser.tryGet(comments, last.id), 404);
  });

  await t.test("公开作者统计与喜欢仅含已发布笔记，且兼容旧编号", async () => {
    const owner = await account("summary_author");
    const fan = await account("summary_reader");
    const note = { authorId: idOf(owner), title: "统计样本", kind: "text", status: "published" };
    const form = new FormData();
    for (const [key, value] of Object.entries({ ...note, legacyId: "stat_public" })) form.set(key, value);
    form.set("photo", new Blob([photoBytes], { type: "image/png" }), "sample.png");
    const post = await superuser.create("posts", form);
    await superuser.create("posts", { ...note, legacyId: "stat_draft", status: "draft", likes: 100 });
    await fan.create("user_interactions", { ownerId: idOf(fan), postId: post.legacyId, kind: "like" });
    const endpoint = "/api/lemo/author-posts?author=";
    const stats = await guest.request("GET", endpoint + idOf(owner));
    assert.equal(stats.status, 200);
    assert.deepEqual(stats.body, { total: 1, likes: 1, highlight: post.id });
    const liked = await guest.request("GET", endpoint + idOf(fan) + "&kind=likes&page=1");
    assert.deepEqual(liked.body, { ids: [post.id], total: 1 });
    await superuser.update("posts", post.id, { status: "removed" });
    assert.deepEqual((await guest.request("GET", endpoint + idOf(fan) + "&kind=likes")).body, { ids: [], total: 0 });
  });

  await t.test("评论校验目标、楼层和不可变字段，帖子兼容空目标类型", async () => {
    const part = await newPart();
    const post = await newPost();
    const otherPart = await newPart();
    const root = await alice.create(comments, commentData(alice, part.id, "mod_part", {
      authorName: "其他作者名", authorHandle: bob.user.handle,
    }));
    assert.equal(root.authorName, alice.user.name);
    assert.equal(root.authorHandle, alice.user.handle);
    const reply = await bob.create(comments, commentData(bob, part.id, "mod_part", { parentId: root.legacyId }));
    assert.equal(reply.authorId, idOf(bob));
    assert.equal(reply.parentId, root.legacyId);
    assert.equal((await guest.get(parts, part.id)).commentCount, 2);
    assert.equal((await guest.get("posts", post.id)).repliesCount, 0);

    rejected(await guest.tryCreate(comments, commentData(alice, part.id, "mod_part")), 400, 403);
    for (const [targetId, type, values] of [
      ["missingtarget01", "mod_part", {}],
      [post.legacyId, "mod_part", {}],
      [part.id, "post", {}],
      [part.id, "unknown", {}],
      [otherPart.id, "mod_part", { parentId: root.legacyId }],
      [post.legacyId, "post", { parentId: root.legacyId }],
      [part.id, "mod_part", { parentId: "missing-parent" }],
      [part.id, "mod_part", { parentId: reply.legacyId }],
    ]) {
      rejected(await bob.tryCreate(comments, commentData(bob, targetId, type, values)), 400, 404);
    }

    rejected(await bob.tryCreate(comments, commentData(bob, otherPart.id, "mod_part", { legacyId: root.legacyId })), 400);

    const input = commentData(bob, part.id, "mod_part", { authorId: idOf(alice) });
    const attributed = await bob.tryCreate(comments, input);
    if (attributed.status === 200) {
      assert.equal((await guest.get(comments, attributed.body.id)).authorId, idOf(bob));
      await bob.remove(comments, attributed.body.id);
    } else {
      rejected(attributed, 400, 403, 404);
      assert.equal((await superuser.list(comments, scope("legacyId", input.legacyId))).length, 0);
    }

    rejected(await bob.tryUpdate(comments, root.id, { text: "他人编辑" }), 404);
    rejected(await bob.tryRemove(comments, root.id), 404);
    for (const patch of [
      { authorId: idOf(bob) }, { targetType: "post" }, { postId: otherPart.id },
      { parentId: "other-floor" }, { legacyId: "other-comment" },
      { authorName: bob.user.name }, { authorHandle: bob.user.handle },
    ]) {
      rejected(await alice.tryUpdate(comments, root.id, patch), 400, 404);
    }
    const edit = await alice.update(comments, root.id, { text: "本人编辑" });
    assert.equal(edit.text, "本人编辑");
    assert.equal(edit.authorId, idOf(alice));
    assert.equal(edit.legacyId, root.legacyId);
    assert.equal(edit.postId, part.id);
    assert.equal(edit.targetType, "mod_part");
    assert.equal(edit.parentId, "");
    assert.equal((await guest.get(parts, part.id)).commentCount, 2);
    assert.equal((await guest.get(parts, otherPart.id)).commentCount, 0);

    const newLegacy = await alice.create(comments, commentData(alice, post.legacyId, ""));
    assert.equal((await guest.get("posts", post.id)).repliesCount, 1);
    await alice.remove(comments, newLegacy.id);
    // 超管在临时库导入一条旧格式记录，验证既有空字段的读取和编辑。
    const legacy = await superuser.create(comments, commentData(alice, post.legacyId, ""));
    assert.equal(legacy.targetType, "");
    const legacyEdit = await alice.update(comments, legacy.id, { text: "兼容旧版" });
    assert.equal(legacyEdit.text, "兼容旧版");
    assert.equal(legacyEdit.targetType, "");
    assert.equal((await guest.get("posts", post.id)).repliesCount, 1);
    assert.equal((await guest.get(parts, part.id)).commentCount, 2);
    assert.equal((await commentsFor(guest, post.legacyId)).some(({ id }) => id === legacy.id), true);
    await alice.remove(comments, legacy.id);
    assert.equal((await guest.get("posts", post.id)).repliesCount, 0);
  });

  await t.test("帖子或作品下架会收窄评论的列表、详情和写入", async () => {
    const part = await newPart();
    const post = await newPost();
    for (const fixture of [
      { collection: parts, row: part, key: part.id, type: "mod_part", unavailable: "hidden", moderator: author },
      { collection: "posts", row: post, key: post.legacyId, type: "post", unavailable: "removed", moderator: admin },
    ]) {
      const { collection, row, key, type, unavailable, moderator } = fixture;
      const initial = await alice.create(comments, commentData(alice, key, type));
      assert.equal((await guest.get(comments, initial.id)).id, initial.id);
      await moderator.update(collection, row.id, { status: unavailable });
      for (const reader of [guest, alice, bob]) {
        rejected(await reader.tryGet(collection, row.id), 404);
        rejected(await reader.tryGet(comments, initial.id), 404);
        assert.deepEqual(await commentsFor(reader, key), []);
      }
      rejected(await bob.tryCreate(comments, commentData(bob, key, type)), 400, 404);
      for (const reader of [author, admin]) {
        assert.equal((await reader.get(comments, initial.id)).id, initial.id);
        assert.ok((await commentsFor(reader, key)).some(({ id }) => id === initial.id));
        if (type === "mod_part") rejected(await reader.tryCreate(comments, commentData(reader, key, type)), 400);
        else await reader.create(comments, commentData(reader, key, type));
      }
      assert.equal((await commentsFor(superuser, key)).length, type === "mod_part" ? 1 : 3);
      await superuser.update(collection, row.id, { status: "published" });
      assert.equal((await commentsFor(guest, key)).length, type === "mod_part" ? 1 : 3);
    }
  });

  await t.test("点赞和收藏隔离本人记录，并发重复只写入一次", async () => {
    const part = await newPart();
    const hidden = await newPart({ status: "hidden" });
    for (const { collection, count } of relationCounts) {
      const own = relationData(alice, part);
      const target = scope("partId", part.id);
      rejected(await guest.tryCreate(collection, own), 400, 403);
      const attributed = await bob.tryCreate(collection, own);
      if (attributed.status === 200) {
        assert.equal((await bob.get(collection, attributed.body.id)).ownerId, idOf(bob));
        await bob.remove(collection, attributed.body.id);
      } else {
        rejected(attributed, 400, 403, 404);
        assert.deepEqual(await superuser.list(collection, target), []);
      }
      rejected(await alice.tryCreate(collection, relationData(alice, hidden)), 400, 404);
      const attempts = await Promise.all(Array.from({ length: 6 }, () => alice.tryCreate(collection, own)));
      const inserted = attempts.filter(({ status }) => status === 200);
      assert.equal(inserted.length, 1, JSON.stringify(attempts));
      for (const result of attempts.filter(({ status }) => status !== 200)) duplicate(result);
      const { body: row } = inserted[0];
      assert.equal(row.ownerId, idOf(alice));
      for (const reader of [guest, bob]) {
        rejected(await reader.tryGet(collection, row.id), 404);
        assert.deepEqual(await reader.list(collection, target), []);
      }
      rejected(await bob.tryRemove(collection, row.id), 404);
      assert.equal((await alice.list(collection, target)).length, 1);
      assert.equal((await guest.get(parts, part.id))[count], 1);
      await alice.remove(collection, row.id);
      rejected(await alice.tryRemove(collection, row.id), 404);
      assert.equal((await guest.get(parts, part.id))[count], 0);
    }
  });

  await t.test("并发增删后作品的三个计数与实际记录一致", async () => {
    const part = await newPart();
    const voters = [alice, bob, author, admin];
    for (const { collection, count } of relationCounts) {
      const created = await Promise.all(voters.map((voter) => voter.create(collection, relationData(voter, part))));
      assert.equal((await superuser.list(collection, scope("partId", part.id))).length, 4);
      assert.equal((await guest.get(parts, part.id))[count], 4);
      await Promise.all(created.map(({ id }, index) => voters[index].remove(collection, id)));
      assert.deepEqual(await superuser.list(collection, scope("partId", part.id)), []);
      assert.equal((await guest.get(parts, part.id))[count], 0);
    }
    const rows = await Promise.all(
      Array.from({ length: 12 }, () => alice.create(comments, commentData(alice, part.id, "mod_part"))),
    );
    assert.equal((await commentsFor(guest, part.id)).length, 12);
    assert.equal((await guest.get(parts, part.id)).commentCount, 12);
    const authorNotice = await notifsFor(author, part.id);
    assert.equal(authorNotice.length, 12);
    for (const { targetType, kind, actorId } of authorNotice) {
      assert.equal(targetType, "mod_part");
      assert.equal(kind, "comment");
      assert.equal(actorId, idOf(alice));
    }
    assert.deepEqual(await notifsFor(guest, part.id), []);
    assert.deepEqual(await notifsFor(bob, part.id), []);
    await Promise.all(rows.map(({ id }) => alice.remove(comments, id)));
    assert.deepEqual(await commentsFor(superuser, part.id), []);
    assert.deepEqual(await notifsFor(superuser, part.id), []);
    assert.equal((await guest.get(parts, part.id)).commentCount, 0);
  });

  await t.test("删除楼层、帖子或作品会清理该目标的数据", async () => {
    const part = await newPart();
    // 两个目标使用相同的业务编号，清理时必须按目标类型区分。
    const post = await newPost({ legacyId: part.id });
    const partFloor = await alice.create(comments, commentData(alice, part.id, "mod_part"));
    const partReply = await bob.create(comments, commentData(bob, part.id, "mod_part", { parentId: partFloor.legacyId }));
    const postFloor = await alice.create(comments, commentData(alice, post.legacyId, "post"));
    rejected(await bob.tryCreate(comments, commentData(bob, post.legacyId, "post", { parentId: partFloor.legacyId })), 400);
    assert.equal((await guest.get("posts", post.id)).repliesCount, 1);
    assert.equal((await guest.get(parts, part.id)).commentCount, 2);
    await alice.remove(comments, partFloor.id);
    rejected(await superuser.tryGet(comments, partReply.id), 404);
    assert.equal((await guest.get(parts, part.id)).commentCount, 0);
    assert.equal((await guest.get("posts", post.id)).repliesCount, 1);

    await alice.create(comments, commentData(alice, part.id, "mod_part"));
    for (const { collection } of relationCounts) {
      await alice.create(collection, relationData(alice, part));
    }
    assert.equal((await notifsFor(superuser, part.id)).length, 2);
    await author.remove(parts, part.id);
    assert.deepEqual((await commentsFor(superuser, part.id)).map(({ id }) => id), [postFloor.id]);
    assert.equal((await notifsFor(superuser, part.id)).length, 1);
    for (const { collection } of relationCounts) {
      assert.deepEqual(await superuser.list(collection, scope("partId", part.id)), []);
    }

    await author.remove("posts", post.id);
    assert.deepEqual(await commentsFor(superuser, post.legacyId), []);
    assert.deepEqual(await notifsFor(superuser, post.legacyId), []);
  });

  await t.test("评论互动继承目标可见性，评论删除时移除互动", async () => {
    const part = await newPart();
    const comment = await alice.create(comments, commentData(alice, part.id, "mod_part"));
    const data = { ownerId: idOf(bob), postId: part.id, commentId: comment.legacyId, emoji: "" };
    const reaction = await bob.create("comment_reactions", data);
    const engagementPath = "/api/lemo/comment-engagement?postId=" + part.id;
    assert.equal((await guest.request("GET", engagementPath)).body.counts[comment.legacyId].likes, 1);
    assert.equal((await guest.get("comment_reactions", reaction.id)).id, reaction.id);
    await author.update(parts, part.id, { status: "hidden" });
    rejected(await guest.tryGet("comment_reactions", reaction.id), 404);
    rejected(await bob.tryGet("comment_reactions", reaction.id), 404);
    assert.deepEqual((await guest.request("GET", engagementPath)).body.counts, {});
    assert.equal((await author.request("GET", engagementPath)).body.counts[comment.legacyId].likes, 1);
    rejected(await alice.tryCreate("comment_reactions", { ...data, ownerId: idOf(alice) }), 400, 404);
    await superuser.remove(comments, comment.id);
    rejected(await superuser.tryGet("comment_reactions", reaction.id), 404);
  });

  await t.test("R-15：legacyId 新写入非空、唯一、不可改（真实触发器）", async () => {
    const id = "integration_legacy_" + randomBytes(4).toString("hex");
    const post = await author.create("posts", {
      legacyId: id, authorId: idOf(author), title: "legacy 守卫", kind: "text", status: "published",
    });
    rejected(await author.tryCreate("posts", {
      legacyId: "", authorId: idOf(author), title: "空标识", kind: "text", status: "published",
    }), 400);
    rejected(await author.tryCreate("posts", {
      legacyId: id, authorId: idOf(author), title: "重复标识", kind: "text", status: "published",
    }), 400);
    rejected(await author.tryUpdate("posts", post.id, { legacyId: id + "_new" }), 400);
    const reread = await superuser.get("posts", post.id);
    assert.equal(reread.legacyId, id, "legacyId 不得被更新改写");
  });

  await t.test("legacyid-diagnose 真实多页：>500 行集合分页完整且 exit 0", async () => {
    const stamp = randomBytes(4).toString("hex");
    for (let i = 0; i < 520; i += 1) {
      await superuser.create("posts", {
        legacyId: `diag_${stamp}_${i}`, authorId: idOf(author), title: "分页诊断 " + i,
        kind: "text", status: "published",
      });
    }
    const script = fileURLToPath(new URL("../../scripts/legacyid-diagnose.mjs", import.meta.url));
    const run = spawnSync(process.execPath, [script, "--json"], {
      encoding: "utf8",
      timeout: 120_000,
      env: {
        ...process.env,
        LEMO_PB_URL: baseUrl,
        LEMO_PB_ADMIN_EMAIL: superuserCredentials.identity,
        LEMO_PB_ADMIN_PASSWORD: superuserCredentials.password,
      },
    });
    /* 种子评论可能存在重复 legacyId（诊断应 exit 1 并报告）；本用例只验分页完整。 */
    assert.ok([0, 1].includes(run.status), run.stderr || run.stdout);
    assert.ok(!String(run.stderr).includes("分页不完整"), run.stderr);
    assert.ok(!String(run.stderr).includes("分页期间总数变化"), run.stderr);
    const report = JSON.parse(run.stdout);
    const postSummary = report.summary;
    assert.ok(postSummary.rows >= 520, JSON.stringify(postSummary));
    const posts = report.groups.filter((g) => g.collection === "posts");
    assert.equal(posts.length, 0, "新造的唯一 legacyId 不应产生重复组");
  });

  await t.test("同业务编号的帖子无法再创建（R-15 唯一触发器），原帖评论与计数保留", async () => {
    const original = await newPost();
    const comment = await alice.create(comments, commentData(alice, original.legacyId, "post"));
    /* R-15：posts.legacyId 新写入唯一触发器；重复编号在写入阶段就 400，
       不再制造“两行同号 → 评论闸拒绝”的存量歧义。 */
    rejected(
      await author.tryCreate("posts", {
        legacyId: original.legacyId, authorId: idOf(author), title: "重复编号",
        kind: "text", status: "published",
      }),
      400,
      500,
    );
    assert.equal((await guest.get(comments, comment.id)).id, comment.id);
    assert.equal((await guest.get("posts", original.id)).repliesCount, 1);
  });

  await t.test("账号删除后移除作品互动，保留其他用户的互动和历史评论", async () => {
    const leaving = await account("integration_leaving");
    const part = await newPart();
    for (const { collection } of relationCounts) {
      await leaving.create(collection, relationData(leaving, part));
      await bob.create(collection, relationData(bob, part));
    }
    const comment = await leaving.create(comments, commentData(leaving, part.id, "mod_part"));
    await superuser.remove("users", idOf(leaving));
    for (const { collection, count } of relationCounts) {
      const rows = await superuser.list(collection, scope("partId", part.id));
      assert.deepEqual(rows.map(({ ownerId }) => ownerId), [idOf(bob)]);
      assert.equal((await guest.get(parts, part.id))[count], 1);
    }
    assert.equal((await guest.get(comments, comment.id)).authorId, idOf(leaving));
    assert.equal((await guest.get(parts, part.id)).commentCount, 1);
  });
});

/* V3.1.1：额度路由的信任边界必须在真 PB 上验证——offline harness 的请求头形状曾与
   真实 `requestInfo().headers`（下划线小写）不一致，导致"CI 全绿但线上 401"。 */
test("AI 额度路由在真实 PB 上受内部凭证保护（V3.1.1）", { timeout: 120_000 }, async (t) => {
  const secret = randomBytes(18).toString("hex");
  const { api: guest, baseUrl, superuser } = await startPocketBase(t, {
    LEMO_INTERNAL_SECRET: secret,
    LEMO_INTERNAL_ALLOW_OPEN: "",
  });
  const password = randomBytes(18).toString("hex");
  const handle = "integration_quota";
  await superuser.create("users", { handle, name: handle, password, passwordConfirm: password });
  const user = await guest.signIn("users", handle, password);

  const rid = "integ-secret-0001";
  const call = async (headers, body = { action: "consume", requestId: rid }) => {
    const response = await fetch(baseUrl + "/api/lemo/agent/usage", {
      method: "POST",
      headers: { Authorization: user.token, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };

  assert.equal((await call({})).status, 401, "缺内部头必须拒绝");
  assert.equal((await call({ "X-Lemo-Internal-Key": "wrong" })).status, 401, "错密钥必须拒绝");

  const ok = await call({ "X-Lemo-Internal-Key": secret });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.remaining, 19);

  const tokens = await call({ "X-Lemo-Internal-Key": secret }, { action: "tokens", requestId: rid, input: 5, output: 5 });
  assert.equal(tokens.status, 200, JSON.stringify(tokens.body));

  const rows = await superuser.list("agent_usage_daily", `ownerId = "${user.user.id}"`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].requestCount, 1);
  assert.equal(rows[0].tokenUsage, 10);
  for (const row of await superuser.list("agent_usage_daily", "")) {
    await superuser.remove("agent_usage_daily", row.id);
  }
});

test("AI 额度：结算事务中途失败整体回滚，故障解除后重试成功", { timeout: 120_000 }, async (t) => {
  const { api: guest, superuser } = await startPocketBase(t, { LEMO_FAULT_AGENT_SETTLE: "global" });
  const password = randomBytes(18).toString("hex");
  const handle = "integration_fault";
  await superuser.create("users", { handle, name: handle, password, passwordConfirm: password });
  const user = await guest.signIn("users", handle, password);
  const ownerId = user.user.id;
  const rid = "integ-fault-" + randomBytes(4).toString("hex");
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

  const consumed = await user.request("POST", "/api/lemo/agent/usage", { action: "consume", requestId: rid });
  assert.equal(consumed.status, 200, JSON.stringify(consumed.body));

  /* 注入点：个人日账本已写、全局日账本更新时抛错 */
  const failed = await user.request("POST", "/api/lemo/agent/usage", {
    action: "tokens", requestId: rid, input: 10, output: 5, status: "done",
  });
  assert.equal(failed.status, 500, JSON.stringify(failed.body));

  const requestRow = (await superuser.list("agent_usage_requests", `requestId = "${rid}"`))[0];
  assert.equal(requestRow.state, "reserved", "事务失败后请求行必须回到 reserved");
  assert.equal(requestRow.settleStatus, "", "settleStatus 不应留下半套值");

  const afterFail = await superuser.list("agent_usage_daily", `date = "${today}"`);
  assert.equal(afterFail.find((row) => row.ownerId === ownerId).tokenUsage, 0, "个人账本必须回滚");
  assert.equal(afterFail.find((row) => row.ownerId === "_global").tokenUsage, 0, "全局账本必须回滚");
  assert.equal(afterFail.find((row) => row.ownerId === ownerId).requestCount, 1, "consume 的计数不能被结算回滚");

  /* 故障只触发一次：重试应成功且只记一次 */
  const retried = await user.request("POST", "/api/lemo/agent/usage", {
    action: "tokens", requestId: rid, input: 10, output: 5, status: "done",
  });
  assert.equal(retried.status, 200, JSON.stringify(retried.body));

  const after = await superuser.list("agent_usage_daily", `date = "${today}"`);
  assert.equal(after.find((row) => row.ownerId === ownerId).tokenUsage, 15);
  assert.equal(after.find((row) => row.ownerId === "_global").tokenUsage, 15);
  const settledRow = (await superuser.list("agent_usage_requests", `requestId = "${rid}"`))[0];
  assert.equal(settledRow.state, "settled");
  assert.equal(settledRow.settleStatus, "done");

  for (const row of await superuser.list("agent_usage_daily", "")) {
    await superuser.remove("agent_usage_daily", row.id);
  }
  for (const row of await superuser.list("agent_usage_requests", "")) {
    await superuser.remove("agent_usage_requests", row.id);
  }
});

/* ============================================================
 * P2 第三批：Worker 任务可靠性（2026-12-06）
 * 原子领取 / 租约与归属 / 过期回收（>50 条）/ 重试上限与终态
 * ============================================================ */

/* ============================================================
 * P2 第三批：Worker 任务可靠性（复审版，真实 processing_workers 身份）
 * 原子领取 / leaseToken 归属 / STL+GLB 成功契约与产物同步 /
 * 过期结算拒绝 / 真实 Pb.reclaimStale 分页 / 管理员重试预算 / 快速重启
 * ============================================================ */

/* ============================================================
 * P2 第三批：Worker 任务可靠性（复审版）
 * 真实 processing_workers 身份 + 原子领取 + leaseToken 归属 +
 * STL/GLB 契约 + 真 Pb.reclaimStale 分页 + runOnce 端到端加工 +
 * 租约丢失隔离 + 产物同步事务 + 管理员重试预算
 * ============================================================ */
test("Worker 可靠性：真实加工身份 + 端到端加工与租约语义", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t);
  const workerEmail = "processor_e2e@lemo.local";
  const workerPassword = randomBytes(18).toString("hex");
  await superuser.create("processing_workers", {
    email: workerEmail,
    password: workerPassword,
    passwordConfirm: workerPassword,
  });
  const login = await fetch(baseUrl + "/api/collections/processing_workers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: workerEmail, password: workerPassword }),
  });
  assert.equal(login.status, 200, "加工身份必须能登录");
  const workerToken = (await login.json()).token;

  const workerCall = async (path, body) => {
    const res = await fetch(baseUrl + path, {
      method: "POST",
      headers: { Authorization: workerToken, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const workerPb = (workerId = "w_real", leaseMs = 60_000, maxAttempts = 2) =>
    new Pb({ baseUrl, identity: workerEmail, password: workerPassword, workerId, leaseMs, maxAttempts });
  const pb = workerPb();

  const created = [];
  const make = async (tag, over = {}) => {
    const row = await superuser.create("upload_jobs", {
      partId: "part_" + tag,
      ownerId: "owner_" + tag,
      inputKey: "mod-parts/owner_" + tag + "/" + tag + ".glb",
      status: "pending",
      stage: "download",
      attempts: 0,
      retryBase: 0,
      ...over,
    });
    created.push(row.id);
    return row;
  };
  const claim = async (workerId = "w_real", leaseMs = 60_000, jobId = "") => {
    const r = await workerCall("/api/lemo/worker/jobs/claim", { workerId, leaseMs, maxAttempts: 2, jobId });
    if (r.status !== 200) throw new Error("claim 失败: " + JSON.stringify(r));
    return r;
  };
  const jobRow = (id) => superuser.get("upload_jobs", id);

  await t.test("并发领取同一条 pending：只有一个赢家", async () => {
    const job = await make("conc");
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        workerCall("/api/lemo/worker/jobs/claim", { workerId: "c_" + i, leaseMs: 60_000, maxAttempts: 3, jobId: job.id })),
    );
    const winners = results.filter((r) => r.status === 200 && r.body.job && r.body.job.id === job.id);
    assert.equal(winners.length, 1, JSON.stringify(results.map((r) => r.body)));
    const row = await jobRow(job.id);
    assert.equal(row.status, "running");
    assert.equal(row.attempts, 1);
    assert.ok(row.leaseToken, "必须写入 leaseToken");
    assert.ok(row.leaseUntil, "必须写入 leaseUntil");
  });

  await t.test("不同执行者归属：非持有者续租/结算 409，持有者 heartbeat 成功", async () => {
    const job = await make("owner");
    const claimed = await claim("worker_A", 60_000, job.id);
    const token = claimed.body.job.leaseToken;
    const intruderHb = await workerCall("/api/lemo/worker/jobs/heartbeat", {
      jobId: job.id, workerId: "worker_B", leaseToken: token, leaseMs: 60_000,
    });
    assert.equal(intruderHb.status, 409, JSON.stringify(intruderHb.body));
    const intruder = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "worker_B", leaseToken: token, status: "succeeded", outputKey: "x.glb",
    });
    assert.equal(intruder.status, 409);
    assert.equal((await jobRow(job.id)).status, "running", "被拒的结算不得改状态");

    const ownerHb = await workerCall("/api/lemo/worker/jobs/heartbeat", {
      jobId: job.id, workerId: "worker_A", leaseToken: token, leaseMs: 60_000,
    });
    assert.equal(ownerHb.status, 200, JSON.stringify(ownerHb.body));
    const ok = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "worker_A", leaseToken: token, status: "succeeded", outputKey: "out.glb", pieces: 2,
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });

  await t.test("STL 成功契约；GLB 不可用 skipped 绕过产物键", async () => {
    const stl = await make("stl", { inputKey: "mod-parts/owner_stl/stl.stl" });
    const claimed = await claim("w_real", 60_000, stl.id);
    const ok = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: stl.id, workerId: "w_real", leaseToken: claimed.body.job.leaseToken,
      status: "succeeded", stage: "skipped", outputKey: "", pieces: 1,
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));

    const glb = await make("glb_skip");
    const claimedGlb = await claim("w_real", 60_000, glb.id);
    const bad = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: glb.id, workerId: "w_real", leaseToken: claimedGlb.body.job.leaseToken,
      status: "succeeded", stage: "skipped", outputKey: "", pieces: 1,
    });
    assert.equal(bad.status, 400, "GLB 不允许 skipped");
  });

  await t.test("GLB 成功：产物键/分件数与 mod_parts 同事务同步", async () => {
    const inputKey = "mod-parts/owner_sync/sync.glb";
    const part = await superuser.create("mod_parts", {
      authorId: "owner_sync", title: "集成测试改件", glbKey: inputKey,
      status: "published", license: "online", processedKey: "", pieceCount: 0,
    });
    const job = await make("sync", { partId: part.id, ownerId: "owner_sync", inputKey });
    const claimed = await claim("w_real", 60_000, job.id);
    const outputKey = inputKey.replace(/\.glb$/i, ".processed.v1.glb");
    const settled = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_real", leaseToken: claimed.body.job.leaseToken,
      status: "succeeded", outputKey, pieces: 7, originalBytes: 100, optimizedBytes: 50,
    });
    assert.equal(settled.status, 200, JSON.stringify(settled.body));
    const after = await superuser.get("mod_parts", part.id);
    assert.equal(after.processedKey, outputKey);
    assert.equal(after.pieceCount, 7);
    await superuser.remove("mod_parts", part.id);
  });

  await t.test("租约过期后结算被拒；同 workerId 重领换新 token，旧 token 失效", async () => {
    const job = await make("lease");
    const first = await claim("w_real", 5000, job.id);
    const oldToken = first.body.job.leaseToken;
    await new Promise((r) => setTimeout(r, 5200));

    const expiredHb = await workerCall("/api/lemo/worker/jobs/heartbeat", {
      jobId: job.id, workerId: "w_real", leaseToken: oldToken, leaseMs: 60_000,
    });
    assert.equal(expiredHb.status, 409, "过期租约不得续命");

    const expired = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_real", leaseToken: oldToken, status: "succeeded", outputKey: "late.glb",
    });
    assert.equal(expired.status, 409);

    const reclaimed = await pb.reclaimStale();
    assert.ok(reclaimed.reclaimed >= 1, JSON.stringify(reclaimed));
    const again = await claim("w_real", 60_000, job.id);
    assert.notEqual(again.body.job.leaseToken, oldToken, "重新领取必须换新 token");
    const staleSettle = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_real", leaseToken: oldToken, status: "succeeded", outputKey: "late.glb",
    });
    assert.equal(staleSettle.status, 409);
    const ok = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_real", leaseToken: again.body.job.leaseToken,
      status: "succeeded", outputKey: "out.glb",
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });

  await t.test("runOnce 端到端：真实 Pb + 本地 transport 完成一次 GLB 加工", async () => {
    const { makeLocalTransport } = await import("../../worker/transport-local.mjs");
    const { runOnce } = await import("../../worker/index.mjs");
    const { makeIO } = await import("../../worker/process.mjs");
    const inDir = await mkdtemp(join(tmpdir(), "lemo-worker-in-"));
    const outDir = await mkdtemp(join(tmpdir(), "lemo-worker-out-"));
    const key = "mod-parts/owner_e2e/e2e.glb";
    const target = join(inDir, key);
    await mkdir(join(inDir, "mod-parts/owner_e2e"), { recursive: true });
    await copyFile(fileURLToPath(new URL("../../public/models/lm01/parts.glb", import.meta.url)), target);

    const part = await superuser.create("mod_parts", {
      authorId: "owner_e2e", title: "端到端改件", glbKey: key,
      status: "published", license: "online", processedKey: "", pieceCount: 0,
    });
    const job = await make("e2e", { partId: part.id, ownerId: "owner_e2e", inputKey: key });

    const transport = makeLocalTransport({ inDir, outDir });
    const io = await makeIO();
    const realClaimAny = pb.claimNext.bind(pb);
    pb.claimNext = async () => (await claim("w_real", 60_000, job.id)).body.job;
    let result;
    try {
      result = await runOnce({ pb, transport, io });
    } finally {
      pb.claimNext = realClaimAny;
    }
    assert.ok(result && result.id === job.id && result.ok === true, JSON.stringify(result));

    const row = await jobRow(job.id);
    assert.equal(row.status, "succeeded");
    assert.ok(row.outputKey && row.outputKey.endsWith(".glb"), "产物键必须写入");
    assert.ok(existsSync(join(outDir, row.outputKey)), "产物必须真的写进 transport");
    const after = await superuser.get("mod_parts", part.id);
    assert.equal(after.processedKey, row.outputKey);
    assert.ok(after.pieceCount > 0);
    await superuser.remove("mod_parts", part.id);
  });

  await t.test("租约在加工期间丢失：不写产物、不假成功", async () => {
    const { makeLocalTransport } = await import("../../worker/transport-local.mjs");
    const { runOnce } = await import("../../worker/index.mjs");
    const { makeIO } = await import("../../worker/process.mjs");
    const inDir = await mkdtemp(join(tmpdir(), "lemo-worker-in2-"));
    const outDir = await mkdtemp(join(tmpdir(), "lemo-worker-out2-"));
    const key = "mod-parts/owner_lost/lost.glb";
    await mkdir(join(inDir, "mod-parts/owner_lost"), { recursive: true });
    await copyFile(fileURLToPath(new URL("../../public/models/lm01/parts.glb", import.meta.url)), join(inDir, key));
    const job = await make("lost", { partId: "part_lost", ownerId: "owner_lost", inputKey: key });

    /* 领到后立刻把租约改成过期，模拟"处理期间租约丢失" */
    const realClaim = pb.claimNext.bind(pb);
    pb.claimNext = async () => {
      const claimed = await realClaim();
      await superuser.update("upload_jobs", claimed.id, { leaseUntil: "2000-01-01 00:00:00" });
      return claimed;
    };
    const putCalls = [];
    const base = makeLocalTransport({ inDir, outDir });
    const transport = { ...base, put: async (k, b) => { putCalls.push(k); return base.put(k, b); } };
    const io = await makeIO();
    const result = await runOnce({ pb, transport, io });
    pb.claimNext = realClaim;

    assert.equal(result.ok, false, "租约丢失必须按失败返回");
    assert.equal(putCalls.length, 0, "租约丢失后不得写 OSS");
    assert.notEqual((await jobRow(job.id)).status, "succeeded", "不得假成功");
  });

  await t.test("常驻周期回收：首次回收时租约未过期不回收，过期后由周期循环回收", async () => {
    const { mainLoop } = await import("../../worker/index.mjs");
    const job = await make("periodic");
    const claimed = await claim("w_periodic", 5000, job.id);
    assert.equal(claimed.body.job.id, job.id);

    const results = [];
    const stub = {
      workerId: "w_periodic",
      leaseMs: 5000,
      maxAttempts: 2,
      leaseToken: "",
      async reclaimStale() {
        const r = await pb.reclaimStale();
        results.push({ at: Date.now(), ...r });
        return r;
      },
      async claimNext() { return null; },
      async expiredReservations() { return []; },
      async listStaleJobs() { return []; },
      async assetReferenced() { return true; },
      async markStage() {},
    };
    const transport = { name: "stub", head: async () => ({ size: 1 }), get: async () => new Uint8Array(), put: async () => "", del: async () => 204 };
    const loop = mainLoop({ pb: stub, transport, io: {}, idleMs: 50, maxIdlePasses: 260, reclaimEveryMs: 300, sweepEveryMs: 3600_000 });
    let loopError = null;
    loop.catch((err) => { loopError = err; });

    try {
      /* 首次回收窗口内：本任务租约尚未到期，必须仍是 running */
      await new Promise((r) => setTimeout(r, 1200));
      assert.ok(results.length >= 2, "周期回收应多次执行，实际 " + results.length);
      assert.equal((await jobRow(job.id)).status, "running", "未到期前任务必须保持 running");

      /* 等租约自然过期，常驻循环应自行把它退回 pending（不再手动调用 reclaim） */
      const deadline = Date.now() + 9000;
      let status = "running";
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
        status = (await jobRow(job.id)).status;
        if (status === "pending") break;
      }
      assert.equal(status, "pending", "租约过期后常驻周期回收必须自动生效");
      assert.ok(results.some((r) => r.reclaimed >= 1), "应至少有一次回收命中: " + JSON.stringify(results));
    } finally {
      await loop.catch(() => {});
      assert.equal(loopError, null, "mainLoop 不应抛错: " + String(loopError));
    }
  });

  await t.test("在途上传跨租约：旧批次延迟结束，产物键隔离且正式 processedKey 指向新批次", async () => {
    const { PIPELINE_VERSION } = await import("../../worker/process.mjs");
    const { makeLocalTransport } = await import("../../worker/transport-local.mjs");
    const inputKey = "mod-parts/owner_inflight/inflight.glb";
    const part = await superuser.create("mod_parts", {
      authorId: "owner_inflight", title: "在途上传测试", glbKey: inputKey,
      status: "published", license: "online", processedKey: "", pieceCount: 0,
    });
    const job = await make("inflight", { partId: part.id, ownerId: "owner_inflight", inputKey });
    const inDir = await mkdtemp(join(tmpdir(), "lemo-worker-in3-"));
    const outDir = await mkdtemp(join(tmpdir(), "lemo-worker-out3-"));
    const transport = makeLocalTransport({ inDir, outDir });
    await mkdir(join(inDir, "mod-parts/owner_inflight"), { recursive: true });
    await copyFile(fileURLToPath(new URL("../../public/models/lm01/parts.glb", import.meta.url)), join(inDir, inputKey));

    /* 批次 A：领到后开始"上传"，但在 PUT 完成前租约丢失 */
    const batchA = await claim("w_a", 5000, job.id);
    const tokenA = batchA.body.job.leaseToken;
    const keyA = `${inputKey.replace(/\.glb$/i, "")}.processed.${PIPELINE_VERSION}-${tokenA}.glb`;

    let releaseA;
    const gateA = new Promise((r) => { releaseA = r; });
    const putA = (async () => {
      await gateA;
      await transport.put(keyA, await transport.get(inputKey));
      return keyA;
    })();

    /* 等租约过期 → 回收 → 批次 B 领取并完成正式上传/结算 */
    await new Promise((r) => setTimeout(r, 5200));
    const reclaimed = await pb.reclaimStale();
    assert.ok(reclaimed.reclaimed >= 1, JSON.stringify(reclaimed));
    const batchB = await claim("w_b", 60_000, job.id);
    const tokenB = batchB.body.job.leaseToken;
    assert.notEqual(tokenB, tokenA);
    const keyB = `${inputKey.replace(/\.glb$/i, "")}.processed.${PIPELINE_VERSION}-${tokenB}.glb`;
    assert.notEqual(keyA, keyB, "两个执行批次的产物键必须不同");
    await transport.put(keyB, await transport.get(inputKey));
    const settledB = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_b", leaseToken: tokenB,
      status: "succeeded", outputKey: keyB, pieces: 4,
    });
    assert.equal(settledB.status, 200, JSON.stringify(settledB.body));
    assert.equal((await superuser.get("mod_parts", part.id)).processedKey, keyB);

    /* 批次 A 的 PUT 这才结束：它能写自己的键，但结算必须 409，且不得改正式产物键 */
    releaseA();
    assert.equal(await putA, keyA);
    assert.ok(existsSync(join(outDir, keyA)), "旧批次会留下自己的对象（已知孤儿，登记为技术债）");
    const settledA = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_a", leaseToken: tokenA,
      status: "succeeded", outputKey: keyA, pieces: 4,
    });
    assert.equal(settledA.status, 409, "旧批次结算必须被拒");
    assert.equal((await superuser.get("mod_parts", part.id)).processedKey, keyB, "正式产物必须始终指向新批次");
    assert.equal((await jobRow(job.id)).status, "succeeded");

    await superuser.remove("mod_parts", part.id);
  });

  await t.test("真实 Pb.reclaimStale：205 条过期 + 3 条有效混合，只回收过期", async () => {
    const validUntil = new Date(Date.now() + 3600_000).toISOString().replace("T", " ");
    const valid = [];
    for (let i = 0; i < 3; i += 1) {
      valid.push(await make("valid_" + i, {
        status: "running", attempts: 1, retryBase: 0,
        leaseOwner: "w_real", leaseToken: "valid-" + i, leaseUntil: validUntil,
      }));
    }
    const stale = [];
    for (let i = 0; i < 205; i += 1) {
      stale.push(await make("stale_" + i, {
        status: "running", attempts: 1, retryBase: 0,
        leaseOwner: "dead", leaseToken: "dead-" + i, leaseUntil: "2000-01-01 00:00:00",
      }));
    }
    const result = await pb.reclaimStale();
    assert.ok(result.reclaimed >= 205, "应至少回收本批 205 条: " + JSON.stringify(result));
    for (const row of [stale[0], stale[204]]) {
      assert.equal((await jobRow(row.id)).status, "pending", "本批过期任务必须全部回收");
    }
    assert.equal((await jobRow(valid[0].id)).status, "running", "有效租约不得被抢");
  });

  await t.test("管理员手动重试：历史 attempts 保留，本轮预算重置", async () => {
    const job = await make("retry");
    const first = await claim("w_real", 60_000, job.id);
    const failed = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_real", leaseToken: first.body.job.leaseToken,
      status: "failed", maxAttempts: 2, error: "第一次失败",
    });
    assert.equal(failed.body.retry, true);
    const second = await claim("w_real", 60_000, job.id);
    assert.equal((await jobRow(job.id)).attempts, 2);
    const terminal = await workerCall("/api/lemo/worker/jobs/settle", {
      jobId: job.id, workerId: "w_real", leaseToken: second.body.job.leaseToken,
      status: "failed", maxAttempts: 2, error: "第二次失败",
    });
    assert.equal(terminal.body.retry, false);
    assert.equal((await jobRow(job.id)).status, "failed");

    const retry = await fetch(baseUrl + "/api/lemo/job-retry", {
      method: "POST",
      headers: { Authorization: superuser.token, "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: job.id }),
    });
    assert.equal(retry.status, 200, await retry.text());
    const row = await jobRow(job.id);
    assert.equal(row.status, "pending");
    assert.equal(row.retryBase, row.attempts, "手动重试应把预算起点推到当前 attempts");
    const third = await claim("w_real", 60_000, job.id);
    assert.equal(third.body.job.id, job.id);
    assert.equal((await jobRow(job.id)).attempts, 3);
  });

  await t.test("普通 PATCH 不能绕过路由：状态/租约/次数/产物键一律被拒", async () => {
    const job = await make("patch");
    for (const patch of [
      { status: "succeeded" },
      { leaseToken: "forged" },
      { outputKey: "evil.glb" },
      { attempts: 9 },
    ]) {
      const res = await fetch(baseUrl + "/api/collections/upload_jobs/records/" + job.id, {
        method: "PATCH",
        headers: { Authorization: workerToken, "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      rejected({ status: res.status, body: await res.json().catch(() => null), label: "PATCH " + JSON.stringify(patch) }, 400, 403, 404);
    }
    assert.equal((await jobRow(job.id)).status, "pending");
    const stageOk = await fetch(baseUrl + "/api/collections/upload_jobs/records/" + job.id, {
      method: "PATCH",
      headers: { Authorization: workerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ stage: "optimize" }),
    });
    assert.equal(stageOk.status, 200, "维护字段 stage 仍可写");
  });

  for (const id of created) {
    try { await superuser.remove("upload_jobs", id); } catch { /* 已删 */ }
  }
});

test("Worker 产物同步故障：结算事务整体回滚（故障注入）", { timeout: 120_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, { LEMO_FAULT_WORKER_SETTLE: "modparts" });
  const workerEmail = "processor_fault@lemo.local";
  const workerPassword = randomBytes(18).toString("hex");
  await superuser.create("processing_workers", {
    email: workerEmail, password: workerPassword, passwordConfirm: workerPassword,
  });
  const login = await fetch(baseUrl + "/api/collections/processing_workers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: workerEmail, password: workerPassword }),
  });
  const workerToken = (await login.json()).token;
  const call = async (path, body) => {
    const res = await fetch(baseUrl + path, {
      method: "POST",
      headers: { Authorization: workerToken, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const inputKey = "mod-parts/owner_fault/fault.glb";
  const part = await superuser.create("mod_parts", {
    authorId: "owner_fault", title: "回滚测试", glbKey: inputKey,
    status: "published", license: "online", processedKey: "", pieceCount: 0,
  });
  const job = await superuser.create("upload_jobs", {
    partId: part.id, ownerId: "owner_fault", inputKey,
    status: "pending", stage: "download", attempts: 0, retryBase: 0,
  });
  const claimed = await call("/api/lemo/worker/jobs/claim", { workerId: "w_fault", leaseMs: 60_000, maxAttempts: 2, jobId: job.id });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  const token = claimed.body.job.leaseToken;

  const settled = await call("/api/lemo/worker/jobs/settle", {
    jobId: job.id, workerId: "w_fault", leaseToken: token,
    status: "succeeded", outputKey: "out.glb", pieces: 3,
  });
  assert.equal(settled.status, 500, JSON.stringify(settled.body));
  const row = await superuser.get("upload_jobs", job.id);
  assert.equal(row.status, "running", "事务回滚后任务必须仍是 running");
  assert.equal(row.outputKey, "", "回滚后不得留下产物键");
  const after = await superuser.get("mod_parts", part.id);
  assert.equal(after.processedKey, "", "回滚后不得留下半套产物键");

  await superuser.remove("mod_parts", part.id);
  await superuser.remove("upload_jobs", job.id);
});

/* ============================================================
 * P2 第五批：设计师索引服务端聚合（2026-12-06）
 * >1000 作品 / >60 设计师 / 跨页排序 / 关键词 / 可见性边界 / 代表作
 * ============================================================ */
test("设计师索引：服务端聚合分页与可见性（真实 PB）", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t);
  const call = async (body) => {
    const res = await fetch(baseUrl + "/api/lemo/designers/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const pw = randomBytes(12).toString("hex");
  /* 65 位设计师：前 64 位各 16 件公开作品（共 1024 > 1000），第 65 位只有 1 件但名字唯一 */
  const designers = [];
  for (let i = 0; i < 64; i += 1) {
    designers.push(await superuser.create("users", {
      handle: `agg_d${String(i).padStart(2, "0")}`,
      name: `聚合设计师${String(i).padStart(2, "0")}`,
      password: pw,
      passwordConfirm: pw,
      verified: true,
    }));
  }
  const uniqueDesigner = await superuser.create("users", {
    handle: "agg_unique",
    name: "关键词甲",
    password: pw,
    passwordConfirm: pw,
    verified: true,
  });

  const createdParts = [];
  for (let i = 0; i < 64; i += 1) {
    for (let k = 0; k < 16; k += 1) {
      createdParts.push(await superuser.create("mod_parts", {
        authorId: designers[i].id,
        title: `聚合作品 ${i}-${k}`,
        glbKey: `mod-parts/${designers[i].id}/agg-${i}-${k}.glb`,
        status: "published",
        license: "online",
      }));
    }
  }
  createdParts.push(await superuser.create("mod_parts", {
    authorId: uniqueDesigner.id,
    title: "唯一作品",
    glbKey: `mod-parts/${uniqueDesigner.id}/agg-unique.glb`,
    status: "published",
    license: "online",
  }));

  await t.test("总数与分页：>1000 作品、>60 设计师不再截断", async () => {
    const first = await call({ page: 1, perPage: 20, sort: "works" });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.totalItems, 65, JSON.stringify(first.body));
    assert.equal(first.body.totalPages, 4);
    assert.equal(first.body.designers.length, 20);

    const pages = [];
    for (let p = 1; p <= 4; p += 1) {
      const res = await call({ page: p, perPage: 20, sort: "works" });
      pages.push(...res.body.designers.map((d) => d.id));
    }
    assert.equal(new Set(pages).size, 65, "四页合计必须覆盖全部 65 位设计师");
    assert.equal(pages.length, 65);
    /* 排序：作品数降序，第一位应是 16 件的那批之一 */
    assert.equal(first.body.designers[0].worksCount, 16);
  });

  await t.test("关键词在全量设计师中匹配（不受前 60 位限制）", async () => {
    const byName = await call({ keyword: "关键词甲", page: 1, perPage: 20, sort: "recommend" });
    assert.equal(byName.status, 200);
    assert.equal(byName.body.totalItems, 1, JSON.stringify(byName.body));
    assert.equal(byName.body.designers[0].id, uniqueDesigner.id);

    const byHandle = await call({ keyword: "agg_unique", page: 1, perPage: 20, sort: "recommend" });
    assert.equal(byHandle.body.totalItems, 1);

    const none = await call({ keyword: "不存在的设计师", page: 1, perPage: 20, sort: "works" });
    assert.equal(none.body.totalItems, 0);
  });

  await t.test("代表作：每位最多 3 件，只取公开作品", async () => {
    const res = await call({ page: 1, perPage: 5, sort: "works" });
    for (const designer of res.body.designers) {
      assert.ok(designer.works.length <= 3, JSON.stringify(designer));
      assert.ok(designer.works.every((w) => w.status === "published"));
    }
  });

  await t.test("可见性：草稿/下架/删除后计数与总数同步", async () => {
    const target = designers[0];
    const before = await call({ keyword: target.handle, page: 1, perPage: 20, sort: "works" });
    assert.equal(before.body.totalItems, 1);
    assert.equal(before.body.designers[0].worksCount, 16);

    /* 新增草稿与下架作品：不计入 */
    await superuser.create("mod_parts", { authorId: target.id, title: "草稿", glbKey: "", status: "hidden", license: "online" });
    await superuser.create("mod_parts", { authorId: target.id, title: "下架", glbKey: "", status: "hidden", license: "online" });
    const still = await call({ keyword: target.handle, page: 1, perPage: 20, sort: "works" });
    assert.equal(still.body.designers[0].worksCount, 16, "草稿/下架不得计入");

    /* 删除一件公开作品：计数 -1 */
    const victim = createdParts.find((p) => p.authorId === target.id);
    await superuser.remove("mod_parts", victim.id);
    const afterDelete = await call({ keyword: target.handle, page: 1, perPage: 20, sort: "works" });
    assert.equal(afterDelete.body.designers[0].worksCount, 15);

    /* 换作者：旧作者 -1、新作者 +1 */
    const mover = createdParts.find((p) => p.authorId === target.id && p.id !== victim.id);
    await superuser.update("mod_parts", mover.id, { authorId: uniqueDesigner.id });
    const afterMove = await call({ keyword: target.handle, page: 1, perPage: 20, sort: "works" });
    assert.equal(afterMove.body.designers[0].worksCount, 14);
    const newOwner = await call({ keyword: "关键词甲", page: 1, perPage: 20, sort: "works" });
    assert.equal(newOwner.body.designers[0].worksCount, 2);

    /* 最后一件也删掉：设计师从索引消失 */
    const rest = createdParts.filter((p) => p.authorId === target.id && p.id !== victim.id && p.id !== mover.id);
    for (const p of rest) await superuser.remove("mod_parts", p.id);
    const gone = await call({ keyword: target.handle, page: 1, perPage: 20, sort: "works" });
    assert.equal(gone.body.totalItems, 0, "没有公开作品的设计师不得出现在索引里");
  });

  await t.test("排序语义：works / latest / recommend 各取所需", async () => {
    const works = await call({ page: 1, perPage: 5, sort: "works" });
    const counts = works.body.designers.map((d) => d.worksCount);
    assert.deepEqual([...counts].sort((a, b) => b - a), counts, "works 必须按作品数降序");

    const latest = await call({ page: 1, perPage: 5, sort: "latest" });
    const times = latest.body.designers.map((d) => d.lastWorkAt);
    assert.deepEqual([...times].sort().reverse(), times, "latest 必须按最近作品时间降序");

    const recommend = await call({ page: 1, perPage: 5, sort: "recommend" });
    assert.equal(recommend.status, 200);
    assert.ok(recommend.body.designers.length > 0);
  });
});

/* ============================================================
 * P2 第五批复审：代表作独立取样、排序决胜、可见性边界与作者资料异常
 * ============================================================ */
test("设计师索引复审：代表作独立、排序决胜与可见性边界（真实 PB）", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t);
  const call = async (body) => {
    const res = await fetch(baseUrl + "/api/lemo/designers/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const pw = randomBytes(12).toString("hex");
  const makeUser = (handle, name, extra = {}) =>
    superuser.create("users", { handle, name, password: pw, passwordConfirm: pw, verified: true, ...extra });
  const makePart = (authorId, tag, status = "published") =>
    superuser.create("mod_parts", {
      authorId,
      title: `复审作品 ${tag}`,
      glbKey: `mod-parts/${authorId}/recheck-${tag}.glb`,
      status,
      license: "online",
    });

  /* 分布极不均：5 / 2 / 1 件；另有作者只有草稿 */
  const authorHeavy = await makeUser("rc_heavy", "重作品作者");
  const authorMid = await makeUser("rc_mid", "中量作者");
  const authorLight = await makeUser("rc_light", "轻量作者");
  const authorDraftOnly = await makeUser("rc_draft", "只有草稿");

  const heavyWorks = [];
  for (let i = 0; i < 5; i += 1) heavyWorks.push(await makePart(authorHeavy.id, `heavy-${i}`));
  await makePart(authorMid.id, "mid-0");
  await makePart(authorMid.id, "mid-1");
  await makePart(authorLight.id, "light-0");
  await makePart(authorDraftOnly.id, "draft-0", "hidden");

  await t.test("代表作按作者独立取前 3（分布极不均也不塌陷）", async () => {
    const res = await call({ keyword: "重作品作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.designers[0].worksCount, 5);
    assert.equal(res.body.designers[0].works.length, 3, "5 件作品应取 3 件代表作");

    const mid = await call({ keyword: "中量作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(mid.body.designers[0].works.length, 2);

    const light = await call({ keyword: "轻量作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(light.body.designers[0].works.length, 1);

    const draftOnly = await call({ keyword: "只有草稿", page: 1, perPage: 20, sort: "works" });
    assert.equal(draftOnly.body.totalItems, 0, "只有草稿的作者不得进索引");
  });

  await t.test("代表作稳定排序：与 created 降序、id 升序一致", async () => {
    const res = await call({ keyword: "重作品作者", page: 1, perPage: 20, sort: "works" });
    const works = res.body.designers[0].works;
    const sorted = [...works].sort((a, b) =>
      String(b.created).localeCompare(String(a.created)) || String(a.id).localeCompare(String(b.id))
    );
    assert.deepEqual(works.map((w) => w.id), sorted.map((w) => w.id));
  });

  /* 同名同作品数：5 位各 2 件，跨页不得重复或漏 */
  const twins = [];
  for (let i = 0; i < 5; i += 1) {
    const user = await makeUser(`rc_twin_${i}`, "重名设计师");
    await makePart(user.id, `twin-${i}-a`);
    await makePart(user.id, `twin-${i}-b`);
    twins.push(user);
  }

  await t.test("同名同作品数作者跨页不重不漏（id 决胜）", async () => {
    const first = await call({ keyword: "重名设计师", page: 1, perPage: 2, sort: "works" });
    assert.equal(first.body.totalItems, 5, JSON.stringify(first.body));
    assert.equal(first.body.totalPages, 3);
    const seen = [];
    for (let p = 1; p <= 3; p += 1) {
      const res = await call({ keyword: "重名设计师", page: p, perPage: 2, sort: "works" });
      seen.push(...res.body.designers.map((d) => d.id));
    }
    assert.equal(seen.length, 5);
    assert.equal(new Set(seen).size, 5, "跨页不得重复");
    for (const user of twins) assert.ok(seen.includes(user.id), "不得漏人");
  });

  /* 25 位设计师共享同一关键词 */
  const sameWord = [];
  for (let i = 0; i < 25; i += 1) {
    const user = await makeUser(`rc_same_${String(i).padStart(2, "0")}`, `同词设计师${String(i).padStart(2, "0")}`);
    await makePart(user.id, `same-${i}`);
    sameWord.push(user);
  }

  await t.test("超过 20 位设计师匹配同一关键词可浏览全部", async () => {
    const first = await call({ keyword: "同词设计师", page: 1, perPage: 20, sort: "recommend" });
    assert.equal(first.body.totalItems, 25, JSON.stringify(first.body));
    assert.equal(first.body.totalPages, 2);
    assert.equal(first.body.designers.length, 20);
    const second = await call({ keyword: "同词设计师", page: 2, perPage: 20, sort: "recommend" });
    const ids = [...first.body.designers, ...second.body.designers].map((d) => d.id);
    assert.equal(new Set(ids).size, 25, "两页必须覆盖全部 25 位");
    for (const user of sameWord) assert.ok(ids.includes(user.id));
  });

  await t.test("官方认证优先排序", async () => {
    await superuser.update("users", authorLight.id, { official: true });
    const res = await call({ keyword: "", page: 1, perPage: 5, sort: "recommend" });
    assert.equal(res.body.designers[0].id, authorLight.id, "官方认证必须排第一: " + JSON.stringify(res.body.designers.map((d) => d.id)));
    assert.equal(res.body.designers[0].official, true);
    await superuser.update("users", authorLight.id, { official: false });
  });

  await t.test("下架后计数下降，重新发布后恢复", async () => {
    const before = await call({ keyword: "重作品作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(before.body.designers[0].worksCount, 5);

    await superuser.update("mod_parts", heavyWorks[0].id, { status: "hidden" });
    const hidden = await call({ keyword: "重作品作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(hidden.body.designers[0].worksCount, 4, "下架后计数 -1");
    assert.equal(hidden.body.designers[0].works.length, 3);

    await superuser.update("mod_parts", heavyWorks[0].id, { status: "published" });
    const back = await call({ keyword: "重作品作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(back.body.designers[0].worksCount, 5, "重新发布后计数恢复");
  });

  await t.test("作者资料异常：已删除作者的作品不进索引", async () => {
    const doomed = await makeUser("rc_doomed", "将被删除的作者");
    await makePart(doomed.id, "doomed-0");
    const before = await call({ keyword: "将被删除的作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(before.body.totalItems, 1);

    await superuser.remove("users", doomed.id);
    const after = await call({ keyword: "将被删除的作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(after.status, 200);
    assert.equal(after.body.totalItems, 0, "作者被删除后不得再出现在索引里");
    assert.equal(after.body.designers.length, 0);
  });

  await t.test("聚合接口只回白名单字段、不留异常细节", async () => {
    const res = await call({ keyword: "重作品作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(res.status, 200);
    const designer = res.body.designers[0];
    assert.ok(!("detail" in res.body), "响应不得包含 detail");
    assert.deepEqual(Object.keys(designer.user).sort(), [
      "avatar", "avatarStyle", "bio", "collectionId", "collectionName", "handle", "id", "name", "official",
    ]);
    assert.ok(!("password" in designer.user) && !("email" in designer.user));
    const work = designer.works[0];
    assert.ok(!("processedKey" in work) || typeof work.processedKey === "string");
    assert.ok(!("ownerId" in work) && !("internalNote" in work));
  });
});

/* ============================================================
 * P2 第五批二次复审：同页多作者代表作逐位校验 + 故障边界
 * ============================================================ */
test("设计师索引：同页多位作者的代表作逐位校验（真实 PB）", { timeout: 180_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t);
  const call = async (body) => {
    const res = await fetch(baseUrl + "/api/lemo/designers/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const pw = randomBytes(12).toString("hex");
  const makeUser = (handle, name) =>
    superuser.create("users", { handle, name, password: pw, passwordConfirm: pw, verified: true });
  const makePart = (authorId, tag, status = "published") =>
    superuser.create("mod_parts", {
      authorId,
      title: `同页作者作品 ${tag}`,
      glbKey: `mod-parts/${authorId}/samepage-${tag}.glb`,
      status,
      license: "online",
    });

  /* 同一页里分布不均：6 件 / 3 件 / 1 件 / 0 件公开（只有草稿） */
  const a = await makeUser("sp_a", "同页作者甲");
  const b = await makeUser("sp_b", "同页作者乙");
  const c = await makeUser("sp_c", "同页作者丙");
  const d = await makeUser("sp_d", "同页作者丁");
  const works = { [a.id]: [], [b.id]: [], [c.id]: [] };
  for (let i = 0; i < 6; i += 1) works[a.id].push(await makePart(a.id, `a-${i}`));
  for (let i = 0; i < 3; i += 1) works[b.id].push(await makePart(b.id, `b-${i}`));
  works[c.id].push(await makePart(c.id, "c-0"));
  await makePart(d.id, "d-hidden", "hidden");

  await t.test("四位作者同页：逐位 min(3, worksCount)、仅公开、归属正确、排序稳定", async () => {
    const res = await call({ keyword: "同页作者", page: 1, perPage: 20, sort: "works" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    /* 丁只有草稿 → 不进索引 */
    assert.equal(res.body.totalItems, 3, JSON.stringify(res.body.designers.map((x) => x.name)));

    const byId = {};
    for (const designer of res.body.designers) byId[designer.id] = designer;

    const expectReps = [
      [a.id, 6, 3],
      [b.id, 3, 3],
      [c.id, 1, 1],
    ];
    for (const [id, worksCount, reps] of expectReps) {
      const designer = byId[id];
      assert.ok(designer, "缺少作者 " + id);
      assert.equal(designer.worksCount, worksCount);
      assert.equal(designer.works.length, reps, `作者 ${id} 应有 ${reps} 件代表作`);
      for (const work of designer.works) {
        assert.equal(work.status, "published", "代表作必须公开");
        assert.equal(work.authorId, id, "代表作必须属于该作者");
      }
      /* 稳定排序：created 降序、id 升序 */
      const sorted = [...designer.works].sort((x, y) =>
        String(y.created).localeCompare(String(x.created)) || String(x.id).localeCompare(String(y.id))
      );
      assert.deepEqual(designer.works.map((w) => w.id), sorted.map((w) => w.id));
    }
    /* 作品数降序：甲(6) → 乙(3) → 丙(1) */
    assert.deepEqual(res.body.designers.map((x) => x.id), [a.id, b.id, c.id]);
  });

  await t.test("代表作二次读取重新校验公开状态：下架后立即消失", async () => {
    await superuser.update("mod_parts", works[a.id][0].id, { status: "hidden" });
    const res = await call({ keyword: "同页作者甲", page: 1, perPage: 20, sort: "works" });
    assert.equal(res.body.designers[0].worksCount, 5);
    assert.equal(res.body.designers[0].works.length, 3);
    assert.ok(
      !res.body.designers[0].works.some((w) => w.id === works[a.id][0].id),
      "已下架作品不得出现在代表作里"
    );
    await superuser.update("mod_parts", works[a.id][0].id, { status: "published" });
  });
});

test("设计师索引：作者资料故障 500，代表作故障降级（真实 PB + 故障注入）", { timeout: 180_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, { LEMO_FAULT_DESIGNERS: "author" });
  const call = async (body) => {
    const res = await fetch(baseUrl + "/api/lemo/designers/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const pw = randomBytes(12).toString("hex");
  const user = await superuser.create("users", {
    handle: "fault_author", name: "故障作者", password: pw, passwordConfirm: pw, verified: true,
  });
  await superuser.create("mod_parts", {
    authorId: user.id,
    title: "故障作品",
    glbKey: `mod-parts/${user.id}/fault-0.glb`,
    status: "published",
    license: "online",
  });

  const res = await call({ keyword: "", page: 1, perPage: 20, sort: "works" });
  assert.equal(res.status, 500, "作者资料查询失败必须整体失败: " + JSON.stringify(res.body));
  assert.equal(res.body.ok, false);
  assert.ok(!("detail" in res.body), "异常响应不得包含 detail");
  assert.ok(!JSON.stringify(res.body).includes("fault injected"));
});

test("设计师索引：代表作查询故障时降级而非 500（真实 PB + 故障注入）", { timeout: 180_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, { LEMO_FAULT_DESIGNERS: "reps" });
  const call = async (body) => {
    const res = await fetch(baseUrl + "/api/lemo/designers/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const pw = randomBytes(12).toString("hex");
  const user = await superuser.create("users", {
    handle: "fault_reps", name: "降级作者", password: pw, passwordConfirm: pw, verified: true,
  });
  for (let i = 0; i < 3; i += 1) {
    await superuser.create("mod_parts", {
      authorId: user.id,
      title: `降级作品 ${i}`,
      glbKey: `mod-parts/${user.id}/degrade-${i}.glb`,
      status: "published",
      license: "online",
    });
  }

  const res = await call({ keyword: "", page: 1, perPage: 20, sort: "works" });
  assert.equal(res.status, 200, "代表作故障必须降级为 200: " + JSON.stringify(res.body));
  assert.equal(res.body.totalItems, 1);
  assert.equal(res.body.designers[0].worksCount, 3, "计数不受代表作故障影响");
  assert.deepEqual(res.body.designers[0].works, [], "代表作降级为空数组");
  assert.ok(!("detail" in res.body));
});

test("AI 额度：长期 reserved 对账只标记不造 token（真实 PB）", { timeout: 120_000 }, async (t) => {
  const secret = "reconcile-secret-1234567890";
  const { baseUrl, superuser } = await startPocketBase(t, { LEMO_INTERNAL_SECRET: secret });
  const call = async (body, key = secret) => {
    const res = await fetch(baseUrl + "/api/lemo/agent/usage/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Lemo-Internal-Key": key },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const row = await superuser.create("agent_usage_requests", {
    requestId: "req_abandon_1", ownerId: "user_a", date: "2026-12-06", state: "reserved",
    inputTokens: 0, outputTokens: 0, remaining: 19,
  });

  const denied = await call({}, "wrong-key");
  assert.equal(denied.status, 401, "内部凭据错误必须拒绝");

  const res = await call({ minAgeMinutes: 0 });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.abandoned, 1);
  assert.ok(!("detail" in res.body));

  const after = await superuser.get("agent_usage_requests", row.id);
  assert.equal(after.settleStatus, "abandoned", "只标记 settleStatus");
  assert.equal(after.state, "reserved", "不得伪造 settled");
  assert.equal(after.inputTokens, 0);
  assert.equal(after.outputTokens, 0);

  const again = await call({ minAgeMinutes: 0 });
  assert.equal(again.body.abandoned, 0, "已标记的行不得重复计数");
});

test("AI 额度对账复审：批处理 / 并发 / 迟到结算（真实 PB）", { timeout: 240_000 }, async (t) => {
  const secret = "reconcile-secret-abcdefghijk";
  const { baseUrl, superuser } = await startPocketBase(t, { LEMO_INTERNAL_SECRET: secret });
  const headers = { "Content-Type": "application/json", "X-Lemo-Internal-Key": secret };
  const reconcile = async (body) => {
    const res = await fetch(baseUrl + "/api/lemo/agent/usage/reconcile", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const seed = async (requestId, ownerId = "u_bulk") =>
    superuser.create("agent_usage_requests", {
      requestId,
      ownerId,
      date: "2026-12-06",
      state: "reserved",
      inputTokens: 0,
      outputTokens: 0,
      remaining: 10,
    });

  await t.test("超过 200 条旧记录也能逐批处理干净", async () => {
    for (let i = 0; i < 205; i += 1) await seed("bulk_" + i);
    const res = await reconcile({ minAgeMinutes: 0, limit: 50, maxBatches: 10 });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.abandoned, 205, JSON.stringify(res.body));
    const again = await reconcile({ minAgeMinutes: 0, limit: 200, maxBatches: 10 });
    assert.equal(again.body.abandoned, 0, "已标记的行不得重复计数");
  });

  await t.test("并发对账不重复计数", async () => {
    for (let i = 0; i < 40; i += 1) await seed("conc_" + i);
    const results = await Promise.all([reconcile({ minAgeMinutes: 0 }), reconcile({ minAgeMinutes: 0 })]);
    const total = results.reduce((n, r) => n + (r.body?.abandoned || 0), 0);
    assert.equal(total, 40, JSON.stringify(results.map((r) => r.body)));
  });

  await t.test("对账不写日账本：先建立真实非零账本，对账前后 tokenUsage 不变", async () => {
    const pw = "ledger-settle-pass-123";
    const user = await superuser.create("users", {
      handle: "ledger_user", name: "账本用户", password: pw, passwordConfirm: pw, verified: true,
    });
    const login = await fetch(baseUrl + "/api/collections/users/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: "ledger_user", password: pw }),
    });
    const userToken = (await login.json()).token;
    /* 真实结算一笔：先 consume 再 tokens，日账本应有非零 tokenUsage */
    const callUsage = async (body) => {
      const res = await fetch(baseUrl + "/api/lemo/agent/usage", {
        method: "POST",
        headers: { ...headers, Authorization: userToken },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    assert.equal((await callUsage({ action: "consume", requestId: "ledger_real_1" })).status, 200);
    assert.equal(
      (await callUsage({ action: "tokens", requestId: "ledger_real_1", status: "ok", input: 13, output: 7, usageState: "complete" })).status,
      200
    );

    const ledger = async () => {
      const res = await fetch(baseUrl + "/api/collections/agent_usage_daily/records?perPage=200&sort=id", {
        headers: { Authorization: superuser.token },
      });
      return (await res.json()).items.map((r) => ({ id: r.id, requestCount: r.requestCount, tokenUsage: r.tokenUsage }));
    };
    const before = await ledger();
    assert.ok(
      before.some((row) => row.tokenUsage > 0),
      "前置条件：必须先有非零 tokenUsage 的真实账本：" + JSON.stringify(before)
    );

    /* 制造一批待对账的 reserved 行，然后对账 */
    for (let i = 0; i < 5; i += 1) await seed("ledger_" + i);
    const res = await reconcile({ minAgeMinutes: 0 });
    assert.ok(res.body.abandoned >= 5, JSON.stringify(res.body));

    const after = await ledger();
    assert.deepEqual(after, before, "对账只标记 settleStatus，不得改动日账本 requestCount/tokenUsage");
  });

  await t.test("迟到结算只增加一次 tokenUsage（不重复计费）", async () => {
    const pw = "late-once-pass-123";
    const user = await superuser.create("users", {
      handle: "late_once", name: "迟到一次", password: pw, passwordConfirm: pw, verified: true,
    });
    const login = await fetch(baseUrl + "/api/collections/users/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: "late_once", password: pw }),
    });
    const userToken = (await login.json()).token;
    const callUsage = async (body) => {
      const res = await fetch(baseUrl + "/api/lemo/agent/usage", {
        method: "POST",
        headers: { ...headers, Authorization: userToken },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    const row = await seed("late_once_1", user.id);
    assert.equal((await callUsage({ action: "consume", requestId: "late_once_1" })).status, 200);
    await reconcile({ minAgeMinutes: 0 });
    const marked = await superuser.get("agent_usage_requests", row.id);
    assert.equal(marked.settleStatus, "abandoned");

    /* 只统计"本人"那一行：全局行（_global）会同时 +N，把它算进来会翻倍 */
    const tokenTotal = async () => {
      const filter = encodeURIComponent(`ownerId="${user.id}"`);
      const res = await fetch(baseUrl + "/api/collections/agent_usage_daily/records?perPage=200&fields=id,tokenUsage&filter=" + filter, {
        headers: { Authorization: superuser.token },
      });
      return (await res.json()).items.reduce((n, r) => n + Number(r.tokenUsage || 0), 0);
    };
    const beforeTokens = await tokenTotal();
    assert.equal(
      (await callUsage({ action: "tokens", requestId: "late_once_1", status: "ok", input: 9, output: 6, usageState: "complete" })).status,
      200
    );
    const afterFirst = await tokenTotal();
    assert.equal(afterFirst - beforeTokens, 15, "迟到结算只增加恰好一次 token 用量");
    /* 重复结算：应被 state='settled' 幂等闸挡住，不再增加 */
    await callUsage({ action: "tokens", requestId: "late_once_1", status: "ok", input: 9, output: 6, usageState: "complete" });
    assert.equal(await tokenTotal(), afterFirst, "重复结算不得二次计费");
  });

  await t.test("迟到结算：标记 abandoned 后真实用量仍能正常结算", async () => {
    const pw = "late-settle-pass-123";
    const user = await superuser.create("users", {
      handle: "late_settle", name: "迟到结算", password: pw, passwordConfirm: pw, verified: true,
    });
    const login = await fetch(baseUrl + "/api/collections/users/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: "late_settle", password: pw }),
    });
    const token = (await login.json()).token;
    const row = await seed("late_req_1", user.id);

    const doomed = await reconcile({ minAgeMinutes: 0 });
    assert.ok(doomed.body.abandoned >= 1, JSON.stringify(doomed.body));
    const marked = await superuser.get("agent_usage_requests", row.id);
    assert.equal(marked.settleStatus, "abandoned");
    assert.equal(marked.state, "reserved");

    const settle = await fetch(baseUrl + "/api/lemo/agent/usage", {
      method: "POST",
      headers: { ...headers, Authorization: token },
      body: JSON.stringify({
        action: "tokens",
        requestId: "late_req_1",
        status: "ok",
        input: 11,
        output: 7,
        usageState: "complete",
      }),
    });
    assert.equal(settle.status, 200, await settle.text());
    const after = await superuser.get("agent_usage_requests", row.id);
    assert.equal(after.state, "settled", "迟到结算必须真正落地");
    assert.equal(after.settleStatus, "ok", "settleStatus 被真实结算覆盖");
    assert.equal(after.inputTokens, 11);
    assert.equal(after.outputTokens, 7);
  });
});

test("孤儿快照：真实 Pb 方法 + 真实 HTTP 读取链路（只读）", { timeout: 120_000 }, async (t) => {
  const { baseUrl, superuser, superuserCredentials } = await startPocketBase(t);
  const { Pb } = await import("../../worker/pb.mjs");
  const { identity: superEmail, password: superPass } = superuserCredentials;
  await superuser.create("processing_workers", {
    email: "snap_worker@lemo.local", password: "snap-worker-pass", passwordConfirm: "snap-worker-pass",
  });

  const makeJob = (row) => superuser.create("upload_jobs", {
    partId: "part_x", ownerId: "owner_x", inputKey: "mod-parts/owner_x/x.glb",
    status: "pending", stage: "download", attempts: 0, retryBase: 0, ...row,
  });
  const part = await superuser.create("mod_parts", {
    authorId: "owner_x", title: "快照作品", glbKey: "mod-parts/owner_x/x.glb",
    status: "published", license: "online", processedKey: "mod-parts/owner_x/x.processed.v1.glb",
  });

  /* 正式引用：任务产物 + 在途租约 + 作品展示键 */
  await makeJob({
    status: "running", leaseOwner: "w", leaseToken: "tok_live",
    leaseUntil: new Date(Date.now() + 3600_000).toISOString().replace("T", " "),
    outputKey: "mod-parts/owner_x/x.processed.v1-keep.glb",
  });
  await makeJob({ status: "succeeded", outputKey: "mod-parts/owner_x/x.processed.v1-final.glb" });

  /* 用 Pb 客户端走真实登录 + 真实 HTTP 分页读取（演练超管身份） */
  const pb = new Pb({ baseUrl, identity: superEmail, password: superPass, collection: "_superusers" });
  const snap = await pb.orphanSnapshot();
  assert.equal(snap.complete, true);
  assert.ok(Array.isArray(snap.outputKeys) && snap.outputKeys.length >= 2, JSON.stringify(snap.outputKeys));
  assert.ok(snap.outputKeys.includes("mod-parts/owner_x/x.processed.v1-keep.glb"));
  assert.ok(snap.processedKeys.includes("mod-parts/owner_x/x.processed.v1.glb"), JSON.stringify(snap.processedKeys));
  assert.ok(snap.inflightTokens.includes("tok_live"), JSON.stringify(snap.inflightTokens));
  assert.deepEqual(Object.keys(snap.totalItems).sort(), ["jobs", "parts"]);
  assert.ok(snap.totalItems.jobs >= 2);
});
