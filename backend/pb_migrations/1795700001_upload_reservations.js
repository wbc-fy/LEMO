/// <reference path="../pb_data/types.d.ts" />
// 上传名额和字节在 SQLite 插入时一起判定；未绑定对象只有在 worker 确认清理后才释放。
migrate((app) => {
  const col = new Collection({
    type: "base", name: "upload_reservations",
    createRule: "@request.auth.id != '' && ownerId = @request.auth.id && consumed = false",
    fields: [
      { name: "ownerId", type: "text", required: true },
      { name: "bytes", type: "number", onlyInt: true, required: true, min: 1, max: 33554432 },
      { name: "ext", type: "select", required: true, maxSelect: 1, values: ["glb", "stl"] },
      { name: "consumed", type: "bool" },
    ],
    indexes: ["CREATE INDEX idx_upload_reservation_owner ON upload_reservations(ownerId)"],
  });
  // 创建响应需供申请人读取刚分配的 id。
  col.viewRule = "@request.auth.id != '' && ownerId = @request.auth.id";
  col.fields.add(new AutodateField({ name: "created", onCreate: true }));
  app.save(col);
  const sql = (query) => app.db().newQuery(query).execute();
  sql(`CREATE TRIGGER lemo_upload_capacity BEFORE INSERT ON upload_reservations
    WHEN (SELECT COUNT(*) FROM mod_parts WHERE authorId=NEW.ownerId) +
         (SELECT COUNT(*) FROM upload_reservations WHERE ownerId=NEW.ownerId AND consumed=0) >= 20
      OR NEW.bytes + (SELECT COALESCE(SUM(bytes),0) FROM upload_reservations WHERE ownerId=NEW.ownerId)
        + (SELECT COALESCE(SUM(originalBytes),0) FROM upload_jobs WHERE ownerId=NEW.ownerId
           AND status='succeeded' AND stage!='swept' AND inputKey NOT LIKE 'mod-parts/%/ticket-%') > 671088640
    BEGIN SELECT RAISE(ABORT,'upload capacity exceeded'); END`);
  for (const event of ["INSERT", "UPDATE OF glbKey"]) {
    const changed = event === "INSERT" ? "" : "AND NEW.glbKey != OLD.glbKey";
    sql(`CREATE TRIGGER lemo_bind_upload_${event === "INSERT" ? "insert" : "update"} AFTER ${event} ON mod_parts
      WHEN NEW.glbKey LIKE 'mod-parts/%/ticket-%' ${changed}
      BEGIN
        UPDATE upload_reservations SET consumed=1 WHERE ownerId=NEW.authorId AND consumed=0
          AND created >= strftime('%Y-%m-%d %H:%M:%fZ','now','-1 hour')
          AND NEW.glbKey='mod-parts/' || ownerId || '/ticket-' || id || '.' || ext;
        SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'invalid upload reservation') END;
        INSERT INTO upload_jobs(partId,ownerId,status,stage,inputKey,created,updated)
          VALUES (NEW.id,NEW.authorId,'pending','download',NEW.glbKey,
            strftime('%Y-%m-%d %H:%M:%fZ','now'),strftime('%Y-%m-%d %H:%M:%fZ','now'));
      END`);
  }
  sql(`CREATE TRIGGER lemo_retire_source AFTER UPDATE OF glbKey ON mod_parts
    WHEN OLD.glbKey != NEW.glbKey BEGIN
      UPDATE upload_jobs SET partDeletedAt=strftime('%Y-%m-%d %H:%M:%fZ','now')
      WHERE partId=OLD.id AND inputKey=OLD.glbKey AND partDeletedAt='';
    END`);
  sql(`CREATE TRIGGER lemo_release_swept_upload AFTER UPDATE OF stage ON upload_jobs WHEN NEW.stage='swept'
    BEGIN DELETE FROM upload_reservations WHERE consumed=1 AND ownerId=NEW.ownerId AND
    NEW.inputKey='mod-parts/' || ownerId || '/ticket-' || id || '.' || ext; END`);
});
