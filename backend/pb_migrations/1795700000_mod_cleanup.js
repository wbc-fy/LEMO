/// <reference path="../pb_data/types.d.ts" />
// 删除时间和父行删除在同一事务。历史孤儿从迁移时重新起算，保留完整恢复窗口。
migrate((app) => {
  const jobs = app.findCollectionByNameOrId("upload_jobs");
  if (!jobs.fields.getByName("partDeletedAt")) {
    jobs.fields.add(new DateField({ name: "partDeletedAt" }));
    app.save(jobs);
  }
  app.db().newQuery(`CREATE TRIGGER IF NOT EXISTS lemo_mod_deleted AFTER DELETE ON mod_parts
    BEGIN UPDATE upload_jobs SET partDeletedAt = strftime('%Y-%m-%d %H:%M:%fZ','now')
    WHERE partId = OLD.id; END`).execute();
  app.db().newQuery(`UPDATE upload_jobs SET partDeletedAt = strftime('%Y-%m-%d %H:%M:%fZ','now')
    WHERE partDeletedAt = '' AND NOT EXISTS (SELECT 1 FROM mod_parts WHERE id = upload_jobs.partId)`).execute();
  // 只保留有同一作者、作品及源文件的成功任务可佐证的历史产物。
  app.db().newQuery(`UPDATE mod_parts SET processedKey = '' WHERE processedKey != '' AND NOT EXISTS
    (SELECT 1 FROM upload_jobs j WHERE j.partId = mod_parts.id AND j.ownerId = mod_parts.authorId
     AND j.inputKey = mod_parts.glbKey AND j.outputKey = mod_parts.processedKey AND j.status = 'succeeded')`).execute();
});
