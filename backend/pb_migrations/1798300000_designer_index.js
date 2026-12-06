/// <reference path="../pb_data/types.d.ts" />
/**
 * 设计师索引聚合索引（V3.1.6 P2 第五批）。
 *
 * `designers.pb.js` 的聚合是：
 *   SELECT authorId, COUNT(*), MAX(created) FROM mod_parts
 *   WHERE status='published' AND authorId!='' GROUP BY authorId
 * 走 (status, authorId, created) 覆盖索引后，GROUP BY 不再需要临时 B 树排序；
 * 代表作窗口函数与 `status='published' && authorId IN (...)` 的取数也复用同一索引。
 *
 * 写两处是有意的：**集合 schema 的 indexes 数组**（PB 控制台/迁移快照可见、可回滚）
 * 与一条 `CREATE INDEX IF NOT EXISTS`（覆盖 schema 写入失败或历史库已手工建过的情况）。
 * down 两处都清理，数据本身不受影响。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("mod_parts");
  const indexSql = "CREATE INDEX `idx_mod_parts_published_author` ON `mod_parts` (`status`, `authorId`, `created`)";
  const indexes = [];
  for (let i = 0; i < collection.indexes.length; i++) indexes.push(String(collection.indexes[i]));
  if (indexes.indexOf(indexSql) === -1) {
    indexes.push(indexSql);
    collection.indexes = indexes;
    app.save(collection);
  }
  app.db().newQuery("CREATE INDEX IF NOT EXISTS `idx_mod_parts_published_author` ON `mod_parts` (`status`, `authorId`, `created`)").execute();
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("mod_parts");
    const kept = [];
    for (let i = 0; i < collection.indexes.length; i++) {
      const sql = String(collection.indexes[i]);
      if (sql.indexOf("idx_mod_parts_published_author") === -1) kept.push(sql);
    }
    collection.indexes = kept;
    app.save(collection);
  } catch (err) {
    /* 集合已不存在时忽略 */
  }
  app.db().newQuery("DROP INDEX IF EXISTS `idx_mod_parts_published_author`").execute();
});
