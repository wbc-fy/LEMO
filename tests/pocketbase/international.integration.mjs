import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startPocketBase } from "./instance.mjs";

test("国际社区只签发专用身份，过期、重放、撤回和停用均拒绝", { timeout: 180000 }, async t => {
  let db;
  t.after(() => db?.close());
  const secret = randomBytes(32).toString("hex");
  const { api, dataDir, baseUrl } = await startPocketBase(t, {
    LEMO_EDITION: "cn", LEMO_BRIDGE_SECRET: secret, LEMO_COMMUNITY_ORIGIN: "https://lemo67.net",
    LEMO_COMMUNITY_REGION: "测试区", LEMO_COMMUNITY_RECIPIENT: "测试接收方", LEMO_COMMUNITY_CONTACT: "support@example.invalid",
    LEMO_COMMUNITY_RIGHTS: "站内申请", LEMO_COMMUNITY_VERSION: "1",
  });
  const password = randomBytes(18).toString("hex");
  const { body: user } = await api.request("POST", "/api/collections/users/records", {
    handle: "edition_user", name: "演练", password, passwordConfirm: password, ageBand: "adult",
  });
  let client = await api.signIn("users", "edition_user", password);
  const path = "/api/lemo/international/";
  const account = (action,revision) => client.request("POST", path + "account", { action, revision });
  const call = async (route, data, key = secret) => {
    const res = await fetch(baseUrl + path + route, {method:"POST",headers:{"Content-Type":"application/json","X-Lemo-Bridge":key},body: JSON.stringify(data)});
    return {status:res.status, ...await res.json()};
  };
  const {revision, accepted, reason, notice} = (await account("status")).body;
  assert.ok(revision && !accepted && reason && notice);
  assert.equal((await account("accept", revision)).status, 403);
  db = new DatabaseSync(join(dataDir,"data.db"));
  db.prepare("UPDATE users SET smsReceipt=? WHERE id=?").run("v1." + "a".repeat(72), user.id);
  assert.equal((await account("issue",revision)).status,403);
  assert.equal((await account("accept","old")).status,403);
  const grant = await account("accept",revision);
  assert.equal(grant.status,200);
  const code = grant.body.code;
  assert.match(code,/^[a-zA-Z0-9]{48}$/);
  assert.equal((await call("exchange",{code},"invalid")).status,403);
  assert.equal((await call("check",{token:code})).status,403);
  const attempts = await Promise.all([call("exchange",{code}),call("exchange",{code})]);
  assert.deepEqual(attempts.map(a=>a.status).sort(), [200,403]);
  const session = attempts.find(a=>a.status===200);
  assert.deepEqual(Object.keys(session).sort(),["admin","status","subject","token"]);
  assert.match(session.subject,/^[a-zA-Z0-9]{32}$/);
  assert.notEqual(session.subject,user.id);
  const check = () => call("check",{token:session.token});
  assert.equal((await check()).subject,session.subject);
  assert.equal((await call("check",{token:session.token, recipient: "z".repeat(32)})).allowed,false);
  assert.equal((await call("check",{token:session.token, recipient: session.subject})).allowed,true);
  for (const [field,deny,allow] of [["youthBand","16-17","adult"],["accountClass","test","member"]]) {
    const set = db.prepare("UPDATE users SET "+field+"=?,classRevision=classRevision+1 WHERE id=?");
    set.run(deny,user.id);
    assert.equal((await check()).status,403);
    set.run(allow,user.id);
  }
  assert.equal((await account("logout")).status,200);
  assert.equal((await check()).status,403);
  assert.equal((await account("issue",revision)).status,403);
  assert.equal((await account("accept",revision)).status,403);
  // PocketBase 同一秒内可能再次返回同一个令牌。只有新令牌才属于新的登录。
  const previous = client.token;
  client = await api.signIn("users", "edition_user", password);
  if (client.token === previous) {
    await new Promise(resolve => setTimeout(resolve, 1010 - Date.now() % 1000));
    client = await api.signIn("users", "edition_user", password);
  }
  assert.ok(client.token !== previous);
  const renewal = await account("issue",revision);
  assert.equal(renewal.status,200);
  const active = await call("exchange",renewal.body);
  assert.equal(active.subject, session.subject);
  const waiting = await account("issue",revision);
  assert.equal((await account("revoke")).status,200);
  assert.equal((await call("check",{token:active.token})).status,403);
  assert.equal((await call("exchange",waiting.body)).status,403);
  assert.equal((await account("issue",revision)).status,403);
  const expires = await account("accept",revision);
  db.exec("UPDATE lemo_community_tickets SET expires=1");
  assert.equal((await call("exchange",expires.body)).status,403);
  const last = await call("exchange",(await account("issue",revision)).body);
  assert.equal(last.status,200);
  db.prepare("UPDATE users SET isBanned=1 WHERE id=?").run(user.id);
  assert.equal((await call("check",{token:last.token})).status,403);
  db.prepare("UPDATE users SET isBanned=0 WHERE id=?").run(user.id);
  assert.equal((await call("check",{token:last.token})).status,403);
  assert.equal((await account("status")).status,401);
});
