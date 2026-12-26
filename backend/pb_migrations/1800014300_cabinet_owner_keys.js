/// <reference path="../pb_data/types.d.ts" />
// 只限制新增，不清洗、改写或合并历史同号行。不同账号仍可使用相同业务编号。
// 历史空 legacyId 的行用真实 id 寻址，新写入也不能抢占该编号。
migrate((app) => {
  for (const table of ["owned_models", "virtual_collectibles", "collection_sets"]) {
    app.db().newQuery(
      "CREATE TRIGGER lemo_" + table + "_owner_key BEFORE INSERT ON " + table +
      " WHEN NEW.legacyId != '' AND EXISTS (SELECT 1 FROM " + table +
      " WHERE ownerId=NEW.ownerId AND (legacyId=NEW.legacyId OR (legacyId='' AND id=NEW.legacyId)))" +
      " BEGIN SELECT RAISE(ABORT, 'duplicate cabinet key'); END"
    ).execute();
  }
}, (app) => {
  for (const table of ["owned_models", "virtual_collectibles", "collection_sets"]) {
    app.db().newQuery("DROP TRIGGER IF EXISTS lemo_" + table + "_owner_key").execute();
  }
});
