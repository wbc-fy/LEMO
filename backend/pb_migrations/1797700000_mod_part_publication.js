/// <reference path="../pb_data/types.d.ts" />

/** 图文发布、店铺归属与既有作品的补传票据。 */
migrate((app) => {
  const parts = app.findCollectionByNameOrId("mod_parts");
  const shops = app.findCollectionByNameOrId("shops");
  const reservations = app.findCollectionByNameOrId("upload_reservations");
  if (!parts.fields.getByName("shopIds")) {
    parts.fields.add(new RelationField({ name: "shopIds", collectionId: shops.id, maxSelect: 100 }));
    app.save(parts);
    // 保留旧作品已有的购买入口，新作品空选则不显示店铺。
    app.db().newQuery(`UPDATE mod_parts SET shopIds = (
      SELECT json_group_array(id) FROM (SELECT id FROM shops
        WHERE ownerId=mod_parts.authorId AND status!='disabled' ORDER BY created,id LIMIT 100)
    )`).execute();
  }
  if (!reservations.fields.getByName("targetPartId")) {
    reservations.fields.add(new TextField({ name: "targetPartId", max: 15 }));
    app.save(reservations);
  }

  const noPhoto = "json_array_length(CASE WHEN json_valid(NEW.effectPhotos) THEN NEW.effectPhotos ELSE '[]' END)=0";
  const wrongShop = `EXISTS (SELECT 1 FROM json_each(NEW.shopIds) AS selected WHERE NOT EXISTS (
    SELECT 1 FROM shops WHERE shops.id=selected.value AND shops.ownerId=NEW.authorId
  ))`;
  for (const event of ["INSERT", "UPDATE"]) {
    // 旧的无图上架行可继续维护，新上架或删光图片时校验。
    const mediaChanged = event === "INSERT" ? "1" :
      "(OLD.status != NEW.status OR OLD.effectPhotos != NEW.effectPhotos OR OLD.glbKey != NEW.glbKey)";
    app.db().newQuery(`CREATE TRIGGER lemo_mod_part_media_${event.toLowerCase()} BEFORE ${event} ON mod_parts
      WHEN NEW.status='published' AND trim(NEW.glbKey)='' AND ${noPhoto} AND ${mediaChanged}
      BEGIN SELECT RAISE(ABORT,'published image-only work needs an image'); END`).execute();
    app.db().newQuery(`CREATE TRIGGER lemo_mod_part_shops_${event.toLowerCase()} BEFORE ${event} ON mod_parts
      WHEN ${wrongShop} BEGIN SELECT RAISE(ABORT,'shop is not owned by the author'); END`).execute();
  }
  app.db().newQuery(`CREATE TRIGGER lemo_mod_part_author_capacity BEFORE INSERT ON mod_parts
    WHEN NEW.authorId!='' AND (SELECT COUNT(*) FROM mod_parts WHERE authorId=NEW.authorId)>=20
    BEGIN SELECT RAISE(ABORT,'author submission capacity reached'); END`).execute();
  app.db().newQuery(`CREATE TRIGGER lemo_mod_part_shop_transfer AFTER UPDATE OF ownerId ON shops
    WHEN OLD.ownerId != NEW.ownerId BEGIN
      UPDATE mod_parts SET rev=rev+1, shopIds=(
        SELECT json_group_array(value) FROM json_each(mod_parts.shopIds) WHERE value != NEW.id
      ) WHERE authorId != NEW.ownerId AND NEW.id IN (SELECT value FROM json_each(mod_parts.shopIds));
    END`).execute();
  configureModPartUploadBindings(app, true);
}, (app) => {
  for (const name of ["media_insert", "media_update", "shops_insert", "shops_update", "author_capacity", "shop_transfer"]) {
    app.db().newQuery("DROP TRIGGER IF EXISTS lemo_mod_part_" + name).execute();
  }
  configureModPartUploadBindings(app, false);
  for (const [name, field] of [["mod_parts", "shopIds"], ["upload_reservations", "targetPartId"]]) {
    const collection = app.findCollectionByNameOrId(name);
    collection.fields.removeByName(field);
    app.save(collection);
  }
  configureModPartUploadBindings(app, false);
});

function configureModPartUploadBindings(app, targeted) {
  const sql = (query) => app.db().newQuery(query).execute();
  for (const name of ["lemo_upload_capacity", "lemo_bind_upload_insert", "lemo_bind_upload_update"]) {
    sql("DROP TRIGGER IF EXISTS " + name);
  }
  const newWork = targeted ? "NEW.targetPartId='' AND" : "";
  const newReservations = targeted ? "AND targetPartId=''" : "";
  const invalidTarget = targeted ? `OR (NEW.targetPartId!='' AND NOT EXISTS (
    SELECT 1 FROM mod_parts WHERE id=NEW.targetPartId AND authorId=NEW.ownerId AND glbKey=''
  ))` : "";
  sql(`CREATE TRIGGER lemo_upload_capacity BEFORE INSERT ON upload_reservations
    WHEN (${newWork} (SELECT COUNT(*) FROM mod_parts WHERE authorId=NEW.ownerId) +
         (SELECT COUNT(*) FROM upload_reservations WHERE ownerId=NEW.ownerId AND consumed=0 ${newReservations}) >= 20)
      OR NEW.bytes + (SELECT COALESCE(SUM(bytes),0) FROM upload_reservations WHERE ownerId=NEW.ownerId)
        + (SELECT COALESCE(SUM(originalBytes),0) FROM upload_jobs WHERE ownerId=NEW.ownerId
           AND status='succeeded' AND stage!='swept' AND inputKey NOT LIKE 'mod-parts/%/ticket-%') > 671088640
      ${invalidTarget}
    BEGIN SELECT RAISE(ABORT,'upload capacity or target rejected'); END`);

  for (const event of ["INSERT", "UPDATE OF glbKey"]) {
    const insert = event === "INSERT";
    const changed = insert ? "" : "AND NEW.glbKey != OLD.glbKey";
    const target = !targeted ? "" : insert
      ? "AND targetPartId=''"
      : "AND (targetPartId='' OR (targetPartId=NEW.id AND OLD.glbKey=''))";
    sql(`CREATE TRIGGER lemo_bind_upload_${insert ? "insert" : "update"} AFTER ${event} ON mod_parts
      WHEN NEW.glbKey LIKE 'mod-parts/%/ticket-%' ${changed}
      BEGIN
        UPDATE upload_reservations SET consumed=1 WHERE ownerId=NEW.authorId AND consumed=0
          AND created >= strftime('%Y-%m-%d %H:%M:%fZ','now','-1 hour')
          AND NEW.glbKey='mod-parts/' || ownerId || '/ticket-' || id || '.' || ext ${target};
        SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'invalid upload reservation') END;
        INSERT INTO upload_jobs(partId,ownerId,status,stage,inputKey,created,updated)
          VALUES (NEW.id,NEW.authorId,'pending','download',NEW.glbKey,
            strftime('%Y-%m-%d %H:%M:%fZ','now'),strftime('%Y-%m-%d %H:%M:%fZ','now'));
      END`);
  }
}
