import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

test("版权声明、匿名通知、反通知和暂停恢复", { timeout: 120000 }, async (t) => {
  let db;
  t.after(() => db?.close());
  const { api: guest, superuser, dataDir, baseUrl } = await startPocketBase(t, { LEMO_COPYRIGHT_REQUIRED: "1", LEMO_TICKET_WRITE: "20" });
  db = new DatabaseSync(join(dataDir, "data.db"));
  async function login(handle, isAdmin) {
    const password = randomBytes(18).toString("hex");
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password, isAdmin });
    return guest.signIn("users", handle, password);
  }
  const user = await login("safety_user", false);
  const admin = await login("safety_mod", true);

  const call = (actor, body) => actor.request("POST", "/api/lemo/copyright", body);
  const ok = async (actor, body) => {
    const r = await call(actor, body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const post = {
    legacyId: "claim_sample",
    kind: "text",
    title: "测试作品",
    board: "广场",
    authorId: user.user.id,
    status: "published",
  };
  assert.equal((await user.request("POST", "/api/collections/posts/records", post)).status, 400);
  const rightsPayload = JSON.stringify({ origin: "own", source: "", version: 1, agree: true, grant: "view" });
  const row = await user.create("posts", { ...post, rightsPayload });
  assert.equal(row.rightsStamp, undefined);
  assert.equal(JSON.parse(db.prepare("SELECT stamp FROM lemo_rights_history").get().stamp).actor, user.user.id);
  const part = await superuser.create("mod_parts", {
    authorId: user.user.id,
    title: "测试零件",
    license: "online",
    status: "published",
    glbKey: "mod-parts/" + user.user.id + "/test.glb",
  });
  const patch = { license: "original", usageGrant: "remix", rightsPaused: true };
  assert.equal((await user.tryUpdate("mod_parts", part.id, patch)).status, 400);
  const grant = { version: 1, agree: true, grant: "print", source: "", origin: "permission" };
  assert.equal(
    (await user.tryUpdate("mod_parts", part.id, { ...patch, rightsPayload: JSON.stringify(grant) })).status,
    400,
  );
  const authorized = await user.update("mod_parts", part.id, {
    ...patch,
    rightsPayload: JSON.stringify({ ...grant, source: "作者授权证明链接" }),
  });
  assert.equal(authorized.usageGrant, "print");
  assert.equal(authorized.rightsPaused, false);
  assert.doesNotMatch(JSON.stringify(authorized), /作者授权证明链接/);
  const claim = {
    action: "submit",
    kind: "mod_parts",
    target: part.id,
    identity: "原作者",
    contact: "private@example.org",
    work: "原作说明和出处",
    evidence: "创作记录与发布时间及证据",
    agree: true,
  };
  const { ticket, id } = await ok(guest, claim);
  const check = (action, revision) => ({
    action,
    id,
    revision,
    note: "内部核查记录材料",
    reply: "请复核这件作品的权属",
  });
  assert.equal((await call(user, check("pause", 0))).status, 403);
  await ok(admin, check("pause", 0));
  assert.equal((await guest.get("mod_parts", part.id)).rightsPaused, true);
  assert.equal((await call(admin, check("restore", 0))).status, 409);
  assert.equal((await ok(user, { action: "list" })).items[0].id, id);
  await ok(user, { ...check("counter", 1), agree: true });
  const queue = await ok(admin, { action: "list", admin: true });
  assert.equal(queue.events.length, 2);
  assert.equal(queue.items[0].counter, "内部核查记录材料");
  const result = await ok(guest, { action: "lookup", ticket });
  assert.equal(result.items[0].state, "待复核");
  assert.doesNotMatch(JSON.stringify(result), /private@|内部核查/);
  await ok(admin, check("hide", 2));
  assert.equal((await guest.request("GET", "/api/collections/mod_parts/records/" + part.id)).status, 404);
  await ok(admin, check("restore", 3));
  assert.equal((await superuser.get("mod_parts", part.id)).status, "pending");
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_claim_log").get().n, 4);
  const second = await ok(guest, { ...claim, kind: "posts", target: post.legacyId });
  await ok(admin, { ...check("hide", 0), id: second.id });
  assert.equal((await superuser.get("posts", row.id)).status, "removed");
  const exhibit = await user.create("owned_models", {
    isPublic: true,
    ownerId: user.user.id,
    legacyId: "rights_exhibit",
    modelName: "展品样例",
    status: "display",
    addedAt: new Date().toISOString(),
    cover: { gradient: ["#123456", "#234567"] },
  });
  const third = await ok(guest, { ...claim, kind: "owned_models", owner: user.user.id, target: exhibit.legacyId });
  await ok(admin, { ...check("hide", 0), id: third.id });
  assert.equal((await superuser.get("owned_models", exhibit.id)).isPublic, false);
  assert.notEqual((await user.tryUpdate("owned_models", exhibit.id, { isPublic: true })).status, 200);
  await ok(admin, { ...check("restore", 1), id: third.id });
  const data = new FormData();
  data.set("name", "测试厂商图");
  data.set("photo", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")], { type:"image/png" }), "sample.png");
  const kit = await superuser.create("kits", data);
  const file = baseUrl + "/api/files/kits/" + kit.id + "/" + kit.photo[0];
  const holds = async () => (await guest.request("GET", "/api/lemo/kit-image-holds")).body;
  const notice = { ...claim, kind: "kits", target: kit.id, owner: user.user.id };
  const fields = "id,updated,name,brand,grade,scale,productType,productNo,priceJpy,machineCode,version,englishName,aliases,jan,janUrl,releaseDate,intro,sourceUrl,extraBarcodes,photo,photoCredit,collectionId,collectionName";
  const page = async (columns = fields, number = 1) => {
    const params = new URLSearchParams({fields:columns,sort:"id",filter:'id="' + kit.id + '"',page:String(number),perPage:"1000"});
    const result = await guest.request("GET", "/api/collections/kits/records?" + params);
    assert.equal(result.status, 200);
    assert.equal(result.body.totalItems, 1);
    assert.equal(result.body.page, number);
    return result.body.items;
  };
  assert.deepEqual(Object.keys((await page("id,updated"))[0]).sort(), ["id","updated"]);
  assert.deepEqual(await page(fields,2), []);
  assert.deepEqual((await page())[0].photo, kit.photo);
  const batch = async () => {
    const params = new URLSearchParams({ fields, sort:"id", filter:"", page:"1", perPage:"1000" });
    const result = await guest.request("GET", "/api/collections/kits/records?" + params);
    assert.equal(result.status, 200);
    const { items, totalItems } = result.body;
    assert.equal(items.length, Math.min(1000, totalItems));
    assert.ok(items.length > 500);
    assert.ok(items.every((item, i) => item.updated && (!i || item.id > items[i-1].id)));
    assert.ok(items.every(item => Object.keys(item).every(key => fields.split(",").includes(key))));
    return items.find(item => item.id === kit.id);
  };
  const artwork = await ok(guest, notice);
  const act = (action, rev) => ({ ...check(action, rev), id: artwork.id, confirm: true });
  assert.equal((await fetch(file)).status, 200);
  assert.equal((await call(user, act("hide", 0))).status, 403);
  assert.deepEqual(await holds(), []);
  await ok(admin, act("hide", 0));
  assert.deepEqual(await holds(), [kit.id]);
  assert.equal((await page())[0].photo, undefined);
  const held = await batch();
  assert.equal(held.id, kit.id);
  assert.equal(held.photo, undefined);
  assert.equal((await page("id,name,photo"))[0].photo, undefined);
  const other = await ok(guest, notice);
  assert.equal((await call(admin, {...act("hide", 0), id:other.id})).status, 409);
  assert.equal((await call(admin, {...act("uphold",1),confirm:false})).status,400);
  assert.equal((await guest.get("kits", kit.id)).photo, undefined);
  assert.equal((await guest.get("kits", kit.id)).name, kit.name);
  for (const suffix of ["", "?thumb=640x0"]) assert.equal((await fetch(file + suffix)).status, 404);
  assert.equal((await call(admin, act("notify", 1))).status, 400);
  await ok(admin, act("uphold", 1));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM lemo_strikes WHERE id=?").get(artwork.id).n, 0);
  assert.equal((await call(admin, act("restore", 1))).status, 409);
  await ok(admin, act("restore", 2));
  assert.deepEqual(await holds(), []);
  assert.equal((await fetch(file)).status, 200);
  assert.deepEqual((await page())[0].photo, kit.photo);
  const stale = await ok(guest, notice);
  await superuser.update("kits", kit.id, {name:"新版本"});
  assert.equal((await call(admin, {...act("hide", 0), id:stale.id})).status, 409);
  assert.equal((await superuser.get("owned_models", exhibit.id)).isPublic, false);
});
