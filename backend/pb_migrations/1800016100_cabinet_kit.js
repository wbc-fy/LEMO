/// <reference path="../pb_data/types.d.ts" />
// 老库可能已有歧义，迁移不擅自挑选赢家。保留旧行供本人确认，禁止新冲突进入库。
// 两表分别约束最终写入点，覆盖并发、旧版、离线重放和内部写入。
migrate(app => {
  for (const event of ["INSERT", "UPDATE"]) {
    const moving = event === "INSERT" ? "" :
      "AND (NEW.siteRef IS NOT OLD.siteRef OR NEW.ownedModelId IS NOT OLD.ownedModelId)";
    const changing = event === "INSERT" ? "" : "AND NEW.kitId IS NOT OLD.kitId";
    app.db().newQuery(`CREATE TRIGGER lemo_kit_link_${event} BEFORE ${event} ON owned_model_parts
      WHEN NEW.siteRef GLOB 'kit:*' ${moving} AND (
        EXISTS (SELECT 1 FROM owned_models WHERE id=NEW.ownedModelId AND kitId!='') OR
        EXISTS (SELECT 1 FROM owned_model_parts WHERE ownedModelId=NEW.ownedModelId
          AND siteRef GLOB 'kit:*' AND id!=NEW.id))
      BEGIN SELECT RAISE(ABORT, '型号关联已变化，请刷新'); END`).execute();
    app.db().newQuery(`CREATE TRIGGER lemo_kit_model_${event} BEFORE ${event} ON owned_models
      WHEN NEW.kitId!='' ${changing} AND EXISTS (
        SELECT 1 FROM owned_model_parts WHERE ownedModelId=NEW.id AND siteRef GLOB 'kit:*')
      BEGIN SELECT RAISE(ABORT, '型号关联已变化，请刷新'); END`).execute();
  }
}, app => {
  for (const event of ["INSERT", "UPDATE"]) {
    for (const table of ["link", "model"])
      app.db().newQuery(`DROP TRIGGER IF EXISTS lemo_kit_${table}_${event}`).execute();
  }
});
