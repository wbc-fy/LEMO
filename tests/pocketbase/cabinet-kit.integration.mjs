import assert from "node:assert/strict";

// 合成私有藏品。通过原站接口写入，直接读临时库确认事务回滚、同号隔离和竞态结果。
export async function verifyCabinetKit({cn, cnDb, a, b, special, similar, there, origin}) {
  const model = await cn.superuser.create("owned_models", {
    isPublic:false,ownerId:a.original,legacyId:"one_model_kit",modelName:"关联演练",status:"display",
    addedAt:new Date().toISOString(),cover:{gradient:["#123456","#234567"]},
  });
  const path = "/api/collections/owned_models/records/"+model.id;
  const relations = "/api/collections/owned_model_parts/records";
  const current = () => cnDb.prepare("SELECT updated,kitId FROM owned_models WHERE id=?").get(model.id);
  const rows = () => cnDb.prepare("SELECT id,siteRef FROM owned_model_parts WHERE ownedModelId=? AND siteRef GLOB 'kit:*'").all(model.id);
  const x = "kit:"+special.id, y = "kit:"+similar.id;
  const bind = siteRef => there(relations,a.tools,{ownedModelId:model.id,siteRef});
  const patch = (token, data, base=current().updated) => there(path+"?expectedUpdatedAt="+encodeURIComponent(base),
    token,data,origin,"PATCH");
  const change = (next, expected, kitId="") => ({kitId,kitChange:{next,expected,keep:""}});
  const free = note => a.client.request("POST",relations,{ownedModelId:model.id,note});
  const filter = "ownedModelId.ownerId='"+a.original+"' && modPartId='' && note!=''";
  const list = () => a.client.request("GET",relations+"?filter="+encodeURIComponent(filter)+"&sort=-created,-id");
  const note = await free("旧改件");
  assert.equal(note.status,200);
  const item = (await list()).body.items.find(r => r.id === note.body.id);
  assert.equal(item.note,"旧改件");
  assert.equal(item.modPartId,"");
  assert.equal(item.siteRef,"");
  const remove = (id, token) => there(relations+"/"+id,token,undefined,origin,"DELETE");
  assert.notEqual((await remove(item.id,b.tools)).status,204);
  const nextNote = await free("新改件");
  assert.equal(nextNote.status,200);
  assert.equal((await a.client.request("DELETE",relations+"/"+item.id)).status,204);
  assert.equal((await remove(nextNote.body.id,a.tools)).status,204);
  const first = await Promise.all([bind(x),bind(y)]);
  assert.equal(first.filter(r => r.status===200).length,1,JSON.stringify(first));
  assert.equal(rows().length,1);
  const old = rows()[0];
  const next = old.siteRef===x ? y : x;
  assert.notEqual((await patch(a.tools,{kitId:special.id})).status,200);
  assert.notEqual((await patch(b.tools,change(next,[old.id]))).status,200);
  assert.notEqual((await patch(a.tools,change(next,[]))).status,200);
  assert.notEqual((await a.client.request("PATCH",path,{...change(next,[old.id]),expectedUpdatedAt:current().updated})).status,200);
  // 旧关系已删、新关系尚未落库时注入数据库失败，旧行号和主记录都必须回滚。
  const previous=current();
  cnDb.exec("CREATE TRIGGER test_kit_failure BEFORE INSERT ON owned_model_parts WHEN NEW.siteRef GLOB 'kit:*' BEGIN SELECT RAISE(ABORT,'测试中断'); END");
  try { assert.notEqual((await patch(a.tools,change(next,[old.id]))).status,200); }
  finally { cnDb.exec("DROP TRIGGER test_kit_failure"); }
  assert.deepEqual(rows(),[old]);
  assert.deepEqual(current(),previous);
  const replaced=await patch(a.tools,change(next,[old.id]));
  assert.equal(replaced.status,200,JSON.stringify(replaced));
  assert.deepEqual(rows().map(r=>r.siteRef),[next]);
  assert.notEqual((await patch(a.tools,change(old.siteRef,[old.id]))).status,200);
  const switched = await a.client.request("PATCH",path,{
    ...change("",[rows()[0].id],special.id),expectedUpdatedAt:current().updated,
  });
  assert.equal(switched.status,200,JSON.stringify(switched));
  assert.equal(current().kitId,special.id);
  assert.deepEqual(rows(),[]);
  assert.notEqual((await bind(x)).status,200);
  const back = await patch(a.tools,change(x,[]));
  assert.equal(back.status,200,JSON.stringify(back));
  assert.equal(current().kitId,"");
  assert.deepEqual(rows().map(r=>r.siteRef),[x]);
  assert.equal((await a.client.request("DELETE",path)).status,204);
  assert.deepEqual(rows(),[]);
}
