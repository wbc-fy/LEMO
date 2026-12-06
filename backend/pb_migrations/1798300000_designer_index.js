/// <reference path="../pb_data/types.d.ts" />
/**
 * 设计师聚合索引（V3.1.6 P2 第五批）。
 *
 * `designers.pb.js` 的聚合是：
 *   SELECT authorId, COUNT(*), MAX(created) FROM mod_parts
 *   WHERE status='published' AND authorId!='' GROUP BY authorId
 * 走 (status, authorId, created) 覆盖索引后，GROUP BY 不再需要临时 B 树；
 * 代表作窗口函数与 `status='published' && authorId IN (...)` 的取数也复用同一索引。
 *
 * ⚠️ 本迁移**已发布**（#91 合并进 main），因此内容冻结、不得再改。
 * 之后发现它只建了 SQLite 索引、没有写进集合 schema（控制台/迁移快照看不到），
 * 由后续迁移 `1798400000_designer_index_schema` 向前修复。
 */
migrate((app) => {
  app.db().newQuery(
    "CREATE INDEX IF NOT EXISTS `idx_mod_parts_published_author` ON `mod_parts` (`status`, `authorId`, `created`)"
  ).execute();
}, (app) => {
  app.db().newQuery("DROP INDEX IF EXISTS `idx_mod_parts_published_author`").execute();
});
