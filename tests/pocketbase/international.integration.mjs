import { test } from "node:test";
import "./shared-account.integration.mjs";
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
  const webGrant = await call("check",{token:session.token,web:true});
  assert.match(webGrant.webCode, /^[A-Za-z0-9]{48}$/);
  const webRequest = (origin, webCode = webGrant.webCode) => fetch(baseUrl + path + "web", {
    method:"POST", headers:{"Content-Type":"application/json",Origin:origin}, body:JSON.stringify({webCode}),
  });
  assert.equal((await webRequest("https://outside.invalid")).status,403);
  const got = await webRequest("https://lemo67.net");
  assert.equal(got.status,200);
  const web = await got.json();
  assert.equal(web.record.id,user.id);
  assert.ok(web.token.startsWith("lweb_"));
  assert.equal(web.subject,session.subject);
  assert.equal((await webRequest("https://lemo67.net")).status,403);
  const delegated = (url, data, token=web.token) => fetch(baseUrl+url,{
    method:data?"POST":"GET",headers:{Authorization:token,"Content-Type":"application/json",Origin:"https://lemo67.net"},
    body:data?JSON.stringify(data):undefined
  });
  assert.deepEqual(await (await delegated(path+"identity",{}, "Bearer "+web.token)).json(),{record:{id:user.id}});
  assert.equal((await client.request("POST", path + "identity", {})).status,403);
  const status = () => delegated("/api/lemo/self-flags");
  assert.equal((await status()).status,200);
  assert.ok(!(await delegated("/api/collections/users/auth-refresh",{})).ok);
  assert.ok(!(await delegated(path+"account",{action:"issue",revision})).ok);
  assert.ok(!(await delegated("/api/lemo/self-flags",undefined,web.token+"invalid")).ok);
  const people = await delegated(path+"people",{ids:[session.subject],direction:"toDomestic"});
  assert.equal(people.status,200);
  assert.equal((await people.json())[session.subject],user.id);
  assert.equal((await client.request("GET", path + "history")).status,403);
  const history = await delegated(path + "history");
  assert.equal(history.status,200);
  assert.deepEqual(await history.json(),{ items:[],hasMore:false });
  const discussion = await call("check",{token:session.token,discussion:{kind:"owned",target:"missing",
    oldParents:Array.from({length:200}, (_,i) => "old_" + String(i).padStart(176,"a"))}});
  assert.equal(discussion.visible,false);
  assert.equal((await call("check",{token:session.token, recipient: "z".repeat(32)})).allowed,false);
  assert.equal((await call("check",{token:session.token, recipient: session.subject})).allowed,true);
  for (const [field,deny,allow] of [["youthBand","16-17","adult"],["accountClass","test","member"]]) {
    const set = db.prepare("UPDATE users SET "+field+"=?,classRevision=classRevision+1 WHERE id=?");
    set.run(deny,user.id);
    assert.equal((await check()).status,403);
    set.run(allow,user.id);
  }
  assert.equal((await account("logout")).status,200);
  assert.ok(!(await status()).ok);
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
