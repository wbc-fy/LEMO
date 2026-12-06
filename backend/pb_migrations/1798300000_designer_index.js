/// <reference path="../pb_data/types.d.ts" />
/**
 * 设计师索引聚合索引（V3.1.6 P2 第五批）。
 *
 * `designers.pb.js` 的聚合是：
 *   SELECT authorId, COUNT(*), MAX(created) FROM mod_parts
 *   WHERE status='published' AND authorId!='' GROUP BY authorId
 * 走 (status, authorId, created) 覆盖索引后，GROUP BY 不再需要临时 B 树排序；
 * 代表作查询是 `status='published' && authorId IN (...)` + `-created`，
 * 同一索引也能覆盖过滤与前缀排序。
 *
 * 只在缺失时创建（幂等）；down 删除索引，数据本身不受影响。
 */
migrate((app) => {
  app.db().newQuery(
    "CREATE INDEX IF NOT EXISTS `idx_mod_parts_published_author` ON `mod_parts` (`status`, `authorId`, `created`)"
  ).execute();
}, (app) => {
  app.db().newQuery("DROP INDEX IF EXISTS `idx_mod_parts_published_author`").execute();
});
