/// <reference path="../pb_data/types.d.ts" />
// 为已有图文作品预留模型上传。数据库同时保证绑定目标、归属和额度。
migrate((app) => {
  const reservations = app.findCollectionByNameOrId("upload_reservations");
  if (!reservations.fields.getByName("targetPartId")) {
    reservations.fields.add(new TextField({ name: "targetPartId", max: 15 }));
    app.save(reservations);
  }
  const sql = (query) => app.db().newQuery(query).execute();
  sql("DROP TRIGGER IF EXISTS lemo_upload_capacity");
  sql(`CREATE TRIGGER lemo_upload_capacity BEFORE INSERT ON upload_reservations
    WHEN (NEW.targetPartId='' AND (SELECT COUNT(*) FROM mod_parts WHERE authorId=NEW.ownerId) +
         (SELECT COUNT(*) FROM upload_reservations WHERE ownerId=NEW.ownerId AND consumed=0 AND targetPartId='') >= 20)
      OR (NEW.targetPartId!='' AND NOT EXISTS (
        SELECT 1 FROM mod_parts WHERE id=NEW.targetPartId AND authorId=NEW.ownerId
          AND status IN ('draft','published') AND glbKey=''
      ))
      OR NEW.bytes + (SELECT COALESCE(SUM(bytes),0) FROM upload_reservations WHERE ownerId=NEW.ownerId)
        + (SELECT COALESCE(SUM(originalBytes),0) FROM upload_jobs WHERE ownerId=NEW.ownerId
           AND status='succeeded' AND stage!='swept' AND inputKey NOT LIKE 'mod-parts/%/ticket-%') > 671088640
    BEGIN SELECT RAISE(ABORT,'upload capacity exceeded or target unavailable'); END`);
  sql(`CREATE TRIGGER lemo_target_upload_insert BEFORE INSERT ON mod_parts
    WHEN EXISTS (SELECT 1 FROM upload_reservations WHERE targetPartId!=''
      AND NEW.glbKey='mod-parts/' || ownerId || '/ticket-' || id || '.' || ext)
    BEGIN SELECT RAISE(ABORT,'upload ticket is bound to an existing part'); END`);
  sql(`CREATE TRIGGER lemo_target_upload_update BEFORE UPDATE OF glbKey ON mod_parts
    WHEN NEW.glbKey!=OLD.glbKey AND EXISTS (
      SELECT 1 FROM upload_reservations WHERE targetPartId!=''
        AND NEW.glbKey='mod-parts/' || ownerId || '/ticket-' || id || '.' || ext
        AND (targetPartId!=OLD.id OR ownerId!=OLD.authorId OR OLD.glbKey!=''
          OR OLD.status NOT IN ('draft','published') OR NEW.status!=OLD.status)
    ) BEGIN SELECT RAISE(ABORT,'upload ticket does not match target part'); END`);
}, (app) => {
  const sql = (query) => app.db().newQuery(query).execute();
  sql("DROP TRIGGER IF EXISTS lemo_target_upload_insert");
  sql("DROP TRIGGER IF EXISTS lemo_target_upload_update");
  sql("DROP TRIGGER IF EXISTS lemo_upload_capacity");
  // 保留票据目标列与原始绑定，避免回滚时丢掉历史数据。
  sql(`CREATE TRIGGER lemo_upload_capacity BEFORE INSERT ON upload_reservations
    WHEN (SELECT COUNT(*) FROM mod_parts WHERE authorId=NEW.ownerId) +
         (SELECT COUNT(*) FROM upload_reservations WHERE ownerId=NEW.ownerId AND consumed=0) >= 20
      OR NEW.bytes + (SELECT COALESCE(SUM(bytes),0) FROM upload_reservations WHERE ownerId=NEW.ownerId)
        + (SELECT COALESCE(SUM(originalBytes),0) FROM upload_jobs WHERE ownerId=NEW.ownerId
           AND status='succeeded' AND stage!='swept' AND inputKey NOT LIKE 'mod-parts/%/ticket-%') > 671088640
    BEGIN SELECT RAISE(ABORT,'upload capacity exceeded'); END`);
});
