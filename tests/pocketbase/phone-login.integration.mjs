import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { version as acceptedRevision } from "../../backend/pb_hooks/_youth.js";
import { pick } from "../../backend/pb_hooks/_youthFeed.js";
import { startPocketBase } from "./instance.mjs";

test("适龄推荐按内容筛选，不因机娘关键词屏蔽普通装备", () => {
  const item = { title: "机娘背包支架", article: "模型拼装说明", info: "装甲", category: "改件" };
  assert.equal(pick(item).title, item.title);
  for (const term of ["身体改件", "人 体 素 体", "成 人 向", "Ｒ－１８", "NSFW", "mecha_girl / 胸", "人体", "human", "https://example.invalid"]) {
    for (const field of ["info", "title", "article"]) assert.equal(pick({ ...item, [field]: term }), null, term);
  }
});

test("短信注册、首次年龄声明与同号登录", { timeout: 120000 }, async t => {
  const secret = randomBytes(32).toString("hex");
  const mock = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const b = JSON.parse(raw);
    let result = {};
    if (req.headers["x-lemo-internal-key"] === secret) {
      if (req.url === "/api/turnstile/verify") result = { ok: true, verified: b.token === "human" };
      else if (b.action === "send" && b.purpose === "register") result = { ok: true, signName: "测试" };
      else if (b.action === "check" && b.purpose === "phone-login" && b.verifyCode === "123456")
        result = { ok: true, receipt: "v1." + "x".repeat(96),
          phoneKey: createHmac("sha256", secret).update(b.phoneNumber).digest("hex") };
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result));
  });
  await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
  let db;
  t.after(() => { db?.close(); mock.close(); });
  const { api, baseUrl, dataDir, superuser } = await startPocketBase(t, {
    LEMO_INTERNAL_SECRET: secret, LEMO_SMS_ENABLED: "1", TURNSTILE_SECRET: "test-only",
    LEMO_SECURITY_STRICT: "1", LEMO_VERIFY_URL: "http://127.0.0.1:" + mock.address().port + "/api/turnstile/verify",
  });
  db = new DatabaseSync(join(dataDir, "data.db"));
  const phone = "13800000000";
  const call = (name, more = {}) => api.request("POST", "/api/lemo/sms/phone-" + name,
    { smsPhone: phone, acceptedRevision, turnstileToken: "human", smsCode: "123456", ...more });
  const send = async (more = {}) => {
    db.exec("DELETE FROM rate_counters WHERE bucket LIKE 'sms:minute:%'");
    assert.equal((await call("send", more)).status, 200);
  };
  const youth = (a, action, band) => fetch(baseUrl + "/api/lemo/youth", {
    method: "POST", headers: { authorization: a.token, "content-type": "application/json" },
    body: JSON.stringify({ accountId: a.record.id, action, band }),
  });
  assert.equal((await call("send", { acceptedRevision: undefined })).status, 400);
  assert.equal((await call("send", { turnstileToken: "" })).status, 400);
  assert.equal((await call("auth")).status, 400);
  assert.equal((await call("send", { acceptedRevision: "old" })).status, 400);
  await send();
  assert.equal((await call("auth", { acceptedRevision: undefined })).status, 400);
  assert.equal((await call("auth", { smsCode: "000000" })).status, 400);
  const first = await call("auth", { isAdmin: true, verified: true, handle: "admin", youthBand: "adult", ageBand: "adult" });
  assert.equal(first.status, 200, first.body.message);
  const a = first.body;
  assert.ok(a.token);
  assert.equal((await superuser.get("users", a.record.id)).signupPolicy, acceptedRevision);
  assert.match(a.record.handle, /^lm_[a-z0-9]{12}$/);
  assert.ok(!a.record.isAdmin && !a.record.verified);
  for (const field of ["phoneKey", "smsReceipt", "youthBand", "signupPolicy", phone]) assert.ok(!JSON.stringify(a).includes(field));
  assert.equal((await call("auth")).status, 400);
  assert.equal((await (await youth(a, "status")).json()).onboarding, true);
  assert.equal((await youth(a, "declare", "adult")).status, 200);
  assert.equal((await youth(a, "declare", "14-15")).status, 403);
  await send();
  const again = (await call("auth")).body;
  assert.equal(again.record.id, a.record.id);
  assert.equal((await (await youth(again, "status")).json()).band, "adult");
  const other = { smsPhone: "13900000000" };
  await send(other);
  const teen = (await call("auth", other)).body;
  assert.notEqual(teen.record.id, a.record.id);
  assert.equal((await youth(teen, "declare", "16-17")).status, 200);
  assert.equal((await youth(teen, "declare", "adult")).status, 403);
  const content = db.prepare("SELECT id FROM posts ORDER BY created DESC,id DESC LIMIT 3").all();
  const post = db.prepare("UPDATE posts SET title=?,excerpt=?,tags=?,status='published',isAd=0,adLabel='' WHERE id=?");
  post.run("拼装模型底座", "将支架插入卡槽", "[]", content[0].id);
  post.run("机娘身体改件", "模型介绍", "[]", content[1].id);
  post.run("不应推荐的模型", "模型介绍", '["R-18"]', content[2].id);
  for (const [name, displayBody, file] of [["机甲背包支架", "mech", "a"], ["模型替换件", "human", "b"], ["成人向机娘身体改件", "none", "c"]]) {
    await superuser.create("mod_parts", {
      authorId: a.record.id, title: name, license: "online", status: "published", intro: "拼装模型配件",
      displayBody, glbKey: "mod-parts/" + a.record.id + "/" + file + ".glb",
    });
  }
  const discover = await youth(teen, "discover");
  assert.equal(discover.status, 200);
  const view = await discover.json();
  if (view.seconds > 0) {
    assert.ok(view.feed.some(item => item.title === "拼装模型底座"));
    assert.ok(view.feed.some(item => item.title === "机甲背包支架"));
    assert.ok(!view.feed.some(item => /机娘身体|不应推荐|模型替换件/.test(item.title)));
    for (const row of view.feed) assert.deepEqual(Object.keys(row).sort(), ["category", "text", "title"]);
  } else assert.equal(view.feed, undefined);
  assert.equal((await (await youth(a, "discover")).json()).feed, undefined);
  await superuser.update("users", a.record.id, { isBanned: true });
  await send();
  assert.equal((await call("auth")).status, 403);
  await superuser.remove("users", a.record.id);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_phone_login").get().n, 1);
});
