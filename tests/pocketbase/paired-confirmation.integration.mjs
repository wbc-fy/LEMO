import assert from "node:assert/strict";

export async function verifyConfirmation({here,there,origin,a,b,cn,cnDb}) {
  const issue = (purpose, user=b, password=user.password) =>
    there("/api/lemo/international/identity", user.tools, {purpose,password});
  const grant = async (purpose,user) => {
    const result = await issue(purpose,user);
    assert.equal(result.status,200,JSON.stringify(result.body));
    assert.match(result.body.code,/^[a-zA-Z0-9]{48}$/);
    return result.body.code;
  };
  const ask = (confirmation,user=b) => here("/api/lemo/privacy/review",user.token,{
    accountId:user.id,action:"list",confirmation,
  });
  assert.equal((await issue("privacy",b,"wrong")).status,403);
  assert.equal((await issue("unknown")).status,403);
  assert.equal((await ask(await grant("privacy",a),a)).status,403);
  assert.equal((await ask(await grant("privacy",a))).status,403);
  const code = await grant("privacy");
  const responses = await Promise.all([ask(code),ask(code)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,403]);
  const day = "2026-01-01";
  const duty = await grant("exportDuty");
  assert.equal((await ask(duty)).status,403);
  const patrol = body => here("/api/lemo/patrol",b.token,{accountId:b.id,...body});
  assert.equal((await patrol({action:"exportDuty",day,confirmation:duty})).status,200);
  assert.equal((await patrol({action:"exportDuty",day,password:b.password})).status,403);
  const {items} = (await patrol({action:"inventory",kind:"profiles",filter:"all"})).body;
  const {id,version,revision} = items.find(x=>x.id===a.id);
  const review = {action:"attest",kind:"profiles",id,version,revision,decision:"checked",confirmed:true,note:"回环验证资料"};
  assert.equal((await patrol({...review,confirmation:await grant("attest")})).status,200);
  const expired = await grant("privacy");
  cnDb.prepare("UPDATE lemo_community_tickets SET expires=0 WHERE stage='confirm:privacy'").run();
  assert.equal((await ask(expired)).status,403);

  const memory = "/api/collections/agent_memories/records";
  const record = await here(memory,b.token,{ownerId:b.id,preference:"回环偏好"});
  assert.equal(record.status,200);
  const path = memory+"/"+record.body.id;
  assert.equal((await here(path,b.token)).body.preference,"回环偏好");
  assert.equal((await here(path,a.token)).status,404);
  assert.equal((await there(memory,b.tools)).status,403);
  assert.equal((await here(path,b.token,{preference:"合成"},origin,"PATCH")).status,200);
  assert.equal((await here(path,b.token,undefined,origin,"DELETE")).status,204);

  const notes = "/api/collections/notifications/records";
  for (const kind of ["system","follow"]) {
    const row = await cn.superuser.create("notifications",{legacyId:"test_"+kind,kind,ownerId:b.original,
      actorId:a.original,actorName:"测试",text:"合成",time:new Date().toISOString()});
    const item = await b.client.request("GET",notes+"/"+row.id);
    assert.equal(item.status,kind==="system"?200:404);
  }
  const page = await b.client.request("GET",notes);
  assert.equal(page.status,200);
  assert.ok(page.body.items.length && page.body.items.every(n=>n.kind==="system"));
  assert.equal(page.body.totalItems,page.body.items.length);
}
