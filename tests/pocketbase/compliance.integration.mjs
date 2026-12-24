import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startPocketBase } from "./instance.mjs";

test("存量专项核查仅本人逐条确认，保留原始证据、私人数据与巡查口径", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api, superuser, dataDir } = await startPocketBase(t);
  db = new DatabaseSync(join(dataDir, "data.db"));
  const password = randomBytes(20).toString("hex");
  const mk = async (handle, isAdmin = false) => {
    await superuser.create("users", { handle, name: handle, isAdmin, password, passwordConfirm: password });
    return api.signIn("users", handle, password);
  };
  const admin = await mk("auditadmin", true),
    user = await mk("audituser");
  const req = (a, b) =>
    a.request("POST", "/api/lemo/patrol", {
      accountId: a.user?.id,
      kind: "users",
      action: "inventory",
      ...b,
    });
  const ok = (r) => {
    assert.equal(r.status, 200, r.body?.message);
    return r.body;
  };
  const list = async (kind, filter = "all") => ok(await req(admin, { kind, filter }));
  assert.equal((await req(api, {})).status, 401);
  assert.equal((await req(user, {})).status, 403);
  assert.equal((await req(admin, { accountId: user.user.id })).status, 403);
  assert.equal((await req(admin, { kind: "private_messages" })).status, 403);
  for (const kind of [
    "profiles",
    "comments",
    "mod_parts",
    "owned_models",
    "virtual_collectibles",
    "collection_sets",
    "owned_albums",
    "shops",
    "owned_model_parts",
    "mod_part_kits",
    "cabinet_journals",
    "cabinet_stages",
    "reports",
    "user_sanctions",
  ])
    await list(kind);
  const post = await user.create("posts", {
    legacyId: "review_a",
    authorId: user.user.id,
    kind: "text",
    title: "历史公开稿件",
    status: "published",
  });
  await user.create("posts", {
    legacyId: "review_b",
    authorId: user.user.id,
    kind: "text",
    title: "私人草稿",
    status: "draft",
  });
  const users = await list("users", "unbound");
  assert.doesNotMatch(JSON.stringify(users), /smsReceipt|password|@|私人草稿/);
  const u = users.items.find((x) => x.id === user.user.id);
  assert.equal(u.posts, 1);
  const body = (kind, x, decision) => ({
    kind,
    action: "attest",
    id: x.id,
    version: x.version,
    revision: x.revision,
    password,
    confirmed: true,
    decision,
    note: "模拟核查依据",
  });
  const b = body("users", u, "member");
  assert.equal((await req(admin, { ...b, confirmed: false })).status, 400);
  assert.equal((await req(admin, { ...b, password: "wrong" })).status, 403);
  ok(await req(admin, b));
  assert.equal((await req(admin, b)).status, 409);
  assert.ok(!(await list("users", "open")).items.some((x) => x.id === u.id));
  assert.equal(ok(await req(admin, { action: "trail", id: u.id })).events[0].actor, admin.user.id);
  const findPost = async () => {
    let cursor = "";
    do {
      const page = ok(await req(admin, { kind: "posts", cursor }));
      const hit = page.items.find((x) => x.id === post.id);
      if (hit) return hit;
      cursor = page.cursor;
    } while (cursor);
  };
  const before = await findPost();

  assert.equal(before.id, post.id);
  db.prepare("UPDATE posts SET title='更新稿件' WHERE id=?").run(post.id);
  assert.equal((await req(admin, body("posts", before, "checked"))).status, 409);
  const hold = body("posts", await findPost(), "hold");
  assert.equal((await req(admin, hold)).status, 400);
  ok(await req(admin, { ...hold, pause: true }));
  assert.equal(await findPost(), undefined);
  assert.equal(db.prepare("SELECT status FROM posts WHERE id=?").get(post.id).status, "pending");
  assert.equal(
    db.prepare("SELECT count(*) n FROM posts WHERE status='draft' AND legacyId='review_b'").get().n,
    1,
  );
  db.exec(
    "INSERT INTO reports(id,status,targetKind,targetId) VALUES ('reportvalid1234','rejected','post','review_a')",
  );
  db.prepare("UPDATE posts SET status='removed',modNote='',removedAt='' WHERE id=?").run(post.id);
  const removed = (await list("removed_posts", "gaps")).items.find((x) => x.id === post.id);
  assert.equal(removed.gaps.length, 2);
  ok(await req(admin, body("removed_posts", removed, "missing")));
  assert.equal(db.prepare("SELECT status FROM posts WHERE id=?").get(post.id).status, "removed");
  await list("hidden_parts");
  const raw = () => db.prepare("SELECT * FROM reports WHERE id='reportvalid1234'").get();
  const old = raw(),
    r = (await list("reports")).items.find((x) => x.id === "reportvalid1234");
  assert.equal(r.gaps.length, 3);
  ok(await req(admin, body("reports", r, "missing")));
  assert.deepEqual(raw(), old);
  for (const filter of ["gaps", "followup"])
    assert.ok((await list("reports", filter)).items.some((x) => x.id === r.id));
  db.exec(
    "INSERT INTO user_sanctions(id,userId,reason,active) VALUES ('sanction1234567','legacyolduser01','迁移回填：既有封禁',0)",
  );
  const sanction = (await list("user_sanctions", "gaps")).items.find((x) => x.id === "sanction1234567");
  assert.equal(sanction.gaps.length, 2);
  ok(await req(admin, body("user_sanctions", sanction, "followup")));
  assert.equal(db.prepare("SELECT active FROM user_sanctions WHERE id='sanction1234567'").get().active, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_patrol_log WHERE action='inspect'").get().n, 0);
});

test("严格环境存量账号：私人可用，公开与管理员放行均核验原作者", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api, superuser, dataDir } = await startPocketBase(t, {
    LEMO_SECURITY_STRICT: "1",
    LEMO_SMS_ENABLED: "0",
  });
  db = new DatabaseSync(join(dataDir, "data.db"));
  const password = randomBytes(20).toString("hex");
  for (const handle of ["legacytest", "legacyadmin"])
    await superuser.create("users", {
      handle,
      name: handle,
      isAdmin: handle === "legacyadmin",
      password,
      passwordConfirm: password,
    });
  const user = await api.signIn("users", "legacytest", password),
    admin = await api.signIn("users", "legacyadmin", password);
  const id = user.user.id;
  const post = { authorId: id, kind: "text", title: "隔离环境演练", legacyId: "strict_a", status: "draft" };
  const draft = await user.create("posts", post);
  assert.equal(draft.status, "draft");
  const set = await user.create("collection_sets", {
    legacyId: "private_set",
    ownerId: id,
    title: "私人收藏集",
    updatedAt: new Date().toISOString(),
  });
  assert.equal((await user.update("collection_sets", set.id, { title: "私人修改" })).title, "私人修改");
  const list = async (kind) =>
    admin.request("POST", "/api/lemo/patrol", { action: "inventory", kind, accountId: admin.user.id });
  const inventory = await list("collection_sets");
  assert.equal(inventory.status, 200);
  assert.doesNotMatch(JSON.stringify(inventory.body), /私人修改/);
  const release = () => user.tryUpdate("posts", draft.id, { status: "pending" });
  assert.equal((await release()).status, 403);
  db.prepare("UPDATE users SET youthBand='adult' WHERE id=?").run(id);
  assert.equal((await release()).status, 403);
  db.prepare("UPDATE posts SET status='pending' WHERE id=?").run(draft.id);
  const approve = () =>
    admin.request("POST", "/api/lemo/patrol", {
      action: "approve",
      kind: "posts",
      id: draft.id,
      updated: draft.updated,
      checked: true,
      note: "模拟人工核验",
    });
  assert.equal((await approve()).status, 403);
  db.prepare("UPDATE users SET smsReceipt=?,youthBand='14-15' WHERE id=?").run("v1." + "x".repeat(80), id);
  assert.equal((await approve()).status, 403);
  db.prepare("UPDATE users SET youthBand='adult' WHERE id=?").run(id);
  assert.equal((await approve()).status, 200);
  assert.equal((await user.get("posts", draft.id)).status, "published");
});

test("分类无授权，停用与恢复分步核验、旧会话失效，保留原始作品和封禁", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api, superuser, dataDir } = await startPocketBase(t);
  db = new DatabaseSync(join(dataDir, "data.db"));
  const password = randomBytes(20).toString("hex");
  const mk = async (handle, isAdmin = false) => {
    await superuser.create("users", { handle, name: handle, isAdmin, password, passwordConfirm: password });
    return api.signIn("users", handle, password);
  };
  const admin = await mk("auditadmin", true),
    user = await mk("audituser");
  const req = (a, b) =>
    a.request("POST", "/api/lemo/patrol", {
      accountId: a.user?.id,
      kind: "users",
      action: "inventory",
      ...b,
    });
  const ok = (r) => {
    assert.equal(r.status, 200, r.body?.message);
    return r.body;
  };
  const list = async (kind, filter = "all") => ok(await req(admin, { kind, filter }));

  const target = user.user.id;
  const item = async () => (await list("users")).items.find((x) => x.id === target);
  const change = async (decision, extra = {}) => {
    const { version, revision } = await item();
    return {
      action: "attest",
      decision,
      id: target,
      version,
      revision,
      password,
      note: "合成记录核查",
      confirmed: true,
      ...extra,
    };
  };
  const access = { targetHandle: "audituser", confirmAccess: true };
  const attempt = () =>
    api.request("POST", "/api/collections/users/auth-with-password", { identity: "audituser", password });
  const forged = { servicePaused: true, platformSample: true, accountClass: "sample", classRevision: 1 };
  const edit = await user.update("users", target, forged);
  assert.equal(edit.platformSample, false);
  assert.equal(edit.accountClass, undefined);
  assert.equal((await item()).category, "unknown");
  assert.equal((await item()).paused, false);
  assert.equal((await req(admin, await change("disable", access))).status, 400);
  assert.equal((await req(admin, await change("official"))).status, 403);
  const me = (await list("users")).items.find((x) => x.id === admin.user.id);
  assert.equal(
    (await req(admin, await change("sample", { id: me.id, revision: me.revision, version: me.version })))
      .status,
    403,
  );
  const post = await user.create("posts", {
    legacyId: "demo_public",
    authorId: target,
    kind: "text",
    title: "示例原稿",
    status: "published",
  });
  const trend = async () =>
    ok(await admin.request("GET", "/api/lemo/admin/community")).daily.reduce((n, x) => n + x.posts, 0);
  const baseline = await trend();
  const sample = await change("sample");
  ok(await req(admin, sample));
  assert.equal((await item()).changed, false);
  assert.equal(await trend(), baseline - 1);
  const sampleEdit = await user.update("users", target, { platformSample: false, accountClass: "member" });
  assert.equal(sampleEdit.platformSample, true);
  assert.equal((await api.get("users", target)).platformSample, true);
  assert.equal((await list("users", "sample")).groups.find((x) => x.category === "sample").posts, 1);
  assert.equal((await list("posts", "unreviewedExamples")).count, 1);
  assert.equal((await attempt()).status, 200);
  assert.equal((await user.tryUpdate("posts", post.id, { title: "不允许新增互动" })).status, 403);
  assert.equal((await req(admin, await change("disable"))).status, 400);
  assert.equal((await req(admin, await change("disable", { ...access, targetHandle: "other" }))).status, 400);
  const lock = await change("disable", access);
  ok(await req(admin, lock));
  assert.equal((await req(admin, lock)).status, 409);
  assert.equal((await attempt()).status, 403);
  assert.equal((await list("users", "disabled")).items[0].id, target);
  assert.notEqual((await user.request("POST", "/api/collections/users/auth-refresh", {})).status, 200);
  assert.notEqual((await user.tryUpdate("users", target, { servicePaused: false })).status, 200);
  assert.equal((await req(admin, await change("member"))).status, 403);
  assert.equal((await api.get("posts", post.id)).title, "示例原稿");
  assert.equal(db.prepare("select count(*) n from user_sanctions where userId=?").get(target).n, 0);
  ok(await req(admin, await change("resume", access)));
  assert.equal((await attempt()).status, 200);
  assert.notEqual((await user.request("POST", "/api/collections/users/auth-refresh", {})).status, 200);
  ok(await req(admin, await change("member")));
  assert.equal((await api.get("users", target)).platformSample, false);
  assert.equal((await list("users", "member")).count, 1);
  assert.equal((await list("posts", "examplePosts")).count, 0);
  assert.equal(await trend(), baseline);
  assert.equal(db.prepare("select count(*) n from lemo_patrol_log where action='attest'").get().n, 4);
});

test("伪造字段不能获得权限，核查入口按管理员限频", { timeout: 120000 }, async (t) => {
  const { api, superuser } = await startPocketBase(t, {
    LEMO_INVENTORY_LIMIT: "2",
    LEMO_COMPLIANCE_LIMIT: "1",
  });
  const password = randomBytes(20).toString("hex");
  const fields = { handle: "samplefake", name: "昵称示例", password, passwordConfirm: password };
  const forged = {
    platformSample: true,
    servicePaused: true,
    accountClass: "official",
    isAdmin: true,
    official: true,
    verified: true,
    isBanned: true,
    classRevision: 9,
  };
  const rec = await api.create("users", { ...fields, ...forged });
  assert.equal(rec.platformSample, false);
  const user = await api.signIn("users", fields.handle, password);
  await user.update("users", rec.id, forged);
  assert.equal((await user.request("GET", "/api/lemo/admin/community")).status, 403);
  const row = await superuser.get("users", rec.id);
  for (const key of ["platformSample", "servicePaused", "isAdmin", "official", "verified", "isBanned"])
    assert.ok(!row[key], key);
  assert.ok(!row.accountClass && !row.classRevision);
  await superuser.create("users", { ...fields, handle: "ratereview", isAdmin: true });
  const admin = await api.signIn("users", "ratereview", password);
  const send = (action) =>
    admin.request("POST", "/api/lemo/patrol", {
      action,
      accountId: admin.user.id,
      kind: "users",
      id: rec.id,
    });
  assert.equal((await send("inventory")).status, 200);
  assert.equal((await send("trail")).status, 200);
  assert.equal((await send("inventory")).status, 429);
  assert.equal((await send("attest")).status, 400);
  assert.equal((await send("attest")).status, 429);
});
