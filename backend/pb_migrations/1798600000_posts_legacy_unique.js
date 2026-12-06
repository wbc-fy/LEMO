/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-15：posts.legacyId 唯一性（新写入闸门）。
 *
 * 背景：legacyId 是帖子详情 URL 与评论/点赞/浏览/通知的关联键，但 1792343520
 * 只建了普通索引；重复行会让评论创建闸要求“恰好 1 行”而永久 400，详情
 * `getFirstListItem` 也可能命中错误行。
 *
 * 为什么不直接 CREATE UNIQUE INDEX：
 *   存量库可能已有重复行（历史探针/导入），直接建唯一索引会让迁移失败、PB 起不来。
 *   本迁移先加 **BEFORE INSERT/UPDATE 触发器**：新写入不允许重复；存量重复行原样保留，
 *   旧链接与关联数据不被删除/重写。存量清理走 `scripts/legacyid-diagnose.mjs` 只读报告，
 *   由所有者确认后再单独做数据修复（不在本迁移里盲删）。
 *
 * 覆盖：INSERT 的 legacyId 非空且已存在；UPDATE OF legacyId 改成另一个已存在的值。
 * 空 legacyId 不拦（历史行/服务端兜底仍可用真实 PB id）。
 */
migrate((app) => {
  try {
    app.db().newQuery("DROP TRIGGER IF EXISTS `lemo_posts_legacy_unique_insert`").execute();
    app.db().newQuery("DROP TRIGGER IF EXISTS `lemo_posts_legacy_unique_update`").execute();
    app.db().newQuery(
      "CREATE TRIGGER `lemo_posts_legacy_unique_insert` BEFORE INSERT ON `posts` " +
      "WHEN NEW.`legacyId` != '' AND EXISTS (" +
      "  SELECT 1 FROM `posts` p WHERE p.`legacyId` = NEW.`legacyId`" +
      ") BEGIN SELECT RAISE(ABORT, 'duplicate post legacyId'); END"
    ).execute();
    app.db().newQuery(
      "CREATE TRIGGER `lemo_posts_legacy_unique_update` BEFORE UPDATE OF `legacyId` ON `posts` " +
      "WHEN NEW.`legacyId` != '' AND NEW.`legacyId` != OLD.`legacyId` AND EXISTS (" +
      "  SELECT 1 FROM `posts` p WHERE p.`legacyId` = NEW.`legacyId`" +
      ") BEGIN SELECT RAISE(ABORT, 'duplicate post legacyId'); END"
    ).execute();
  } catch (e) {
    console.log("[security] posts legacyId 唯一触发器创建失败: " + e);
  }
}, (app) => {
  try {
    app.db().newQuery("DROP TRIGGER IF EXISTS `lemo_posts_legacy_unique_insert`").execute();
    app.db().newQuery("DROP TRIGGER IF EXISTS `lemo_posts_legacy_unique_update`").execute();
  } catch (e) { /* ignore */ }
});
