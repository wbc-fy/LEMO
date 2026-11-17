/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 安全债收口（TODO §3）：build_sessions 匿名可读 → 私有化。
 *   建表迁移 1792229127 的 listRule/viewRule 为 ""（匿名全读），179343522 同段
 *   只收紧了 update/delete 没碰 list/view → 任何人可枚举「谁在拼哪个型号/第几步」。
 *   照 notifications 私有化先例（1792441601）收紧到本人；前端读路径本就带
 *   ownerId= 过滤（core.ts），收紧后不破。幂等：已是本人规则即跳过。
 */
migrate((app) => {
  const RULE = "ownerId = @request.auth.id";
  let collection;
  try {
    collection = app.findCollectionByNameOrId("build_sessions");
  } catch (e) {
    return;
  }
  if (collection.listRule === RULE && collection.viewRule === RULE) return;
  collection.listRule = RULE;
  collection.viewRule = RULE;
  app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("build_sessions");
  } catch (e) {
    return;
  }
  collection.listRule = "";
  collection.viewRule = "";
  app.save(collection);
});