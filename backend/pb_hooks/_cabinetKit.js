// 只在主记录的版本事务已取得写锁后调用。比较的是本人实际读取过的关系行，
// 国内端只提交不透明行号，不接收国外目录编号。旧客户端无需发送该字段。
function replace(tx, e, change, conflict) {
  const model = e.record;
  if (!e.auth || e.auth.collection().name !== "users" || e.auth.id !== model.getString("ownerId"))
    throw new ForbiddenError();
  const id = model.id;
  const current = tx.findRecordById("owned_models", id);
  if (current.getString("ownerId") !== e.auth.id) throw new ForbiddenError();
  const { expected, next, keep } = change;
  if (!Array.isArray(expected) || expected.length > 100 || !expected.every(key => typeof key === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(key)) ||
      typeof next !== "string" || (next && !/^kit:[a-z0-9]{15}$/.test(next)) ||
      typeof keep !== "string" || (keep && !expected.includes(keep)) ||
      (next && keep) || ((next || keep) && model.getString("kitId"))) throw new BadRequestError();
  const old = tx.findRecordsByFilter("owned_model_parts", "ownedModelId={:id} && siteRef~'kit:'", "id", 101, 0, {id});
  if (old.length !== expected.length || old.some(row => !expected.includes(row.id))) throw conflict();

  let replacement;
  if (next) {
    replacement = new Record(tx.findCollectionByNameOrId("owned_model_parts"));
    replacement.set("ownedModelId", id);
    replacement.set("siteRef", next);
    require(__hooks + "/_sitePermissions.js").guardLink({record:replacement, requestEvent:e.requestEvent}, false);
    require(__hooks + "/_patrol.js").review(tx, replacement, "owned_model_parts", false);
  }
  for (const row of old) if (row.id !== keep) tx.delete(row);
  if (replacement) {
    // 核心 PATCH 仍负责主记录校验、审核及更新。旧共享外键仅在此事务内提前清空，
    // 让互斥约束在每条语句后都成立。任一步失败将连同旧关系一起回滚。
    if (current.getString("kitId"))
      tx.db().newQuery("UPDATE owned_models SET kitId='' WHERE id={:id}").bind({id}).execute();
    tx.save(replacement);
  }
}

module.exports = { replace };
