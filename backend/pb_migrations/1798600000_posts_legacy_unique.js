/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-15（第二轮复审修订）：业务标识 legacyId 的完整性。
 *
 * 规则（所有含 legacyId 的业务内容表）：
 *   1. INSERT 不得为空：新记录必须带业务标识，防止“无 id 行”绕过详情/关联；
 *   2. UPDATE 不得改：已生成的 legacyId 是详情 URL、评论/点赞/浏览/通知的关联键，
 *      客户端（含作者）不得重写；维修走离线迁移/直接 DB 并临时停触发器。
 *   3. posts 额外要求唯一：重复 legacyId 会让评论闸“唯一命中”永久 400、详情串行。
 *      存量重复不删/不改（旧链接保留），由只读诊断脚本报告，所有者决策后单独修复。
 *
 * 第二轮复审：触发器创建失败不再吞异常——任何一条建不出来就让迁移失败；
 * 建完逐一核对，缺一即抛错，避免“迁移成功但闸门没上”。
 *
 * 覆盖表：posts/comments/owned_models/virtual_collectibles/collection_sets/mod_parts。
 * notifications/orgs/ad_slots 由服务端/运营写，不在普通用户路径，暂不纳入。
 */
migrate((app) => {
  /* mod_parts 的对外业务键是 PB 行 id（legacyId 仅兼容列、可空），不纳入非空约束。 */
  const LEGACY_TABLES = [
    "posts",
    "comments",
    "owned_models",
    "virtual_collectibles",
    "collection_sets",
  ];
  const expected = [];

  const create = (name, sql) => {
    app.db().newQuery("DROP TRIGGER IF EXISTS `" + name + "`").execute();
    app.db().newQuery(sql).execute();
    expected.push(name);
  };

  for (const table of LEGACY_TABLES) {
    create(
      "lemo_" + table + "_legacy_nonempty_insert",
      "CREATE TRIGGER `lemo_" + table + "_legacy_nonempty_insert` BEFORE INSERT ON `" + table + "` " +
      "WHEN NEW.`legacyId` IS NULL OR trim(NEW.`legacyId`) = '' " +
      "BEGIN SELECT RAISE(ABORT, 'legacyId is required'); END"
    );
    create(
      "lemo_" + table + "_legacy_immutable_update",
      "CREATE TRIGGER `lemo_" + table + "_legacy_immutable_update` BEFORE UPDATE OF `legacyId` ON `" + table + "` " +
      "WHEN OLD.`legacyId` != '' AND NEW.`legacyId` != OLD.`legacyId` " +
      "BEGIN SELECT RAISE(ABORT, 'legacyId is immutable'); END"
    );
  }

  create(
    "lemo_posts_legacy_unique_insert",
    "CREATE TRIGGER `lemo_posts_legacy_unique_insert` BEFORE INSERT ON `posts` " +
    "WHEN NEW.`legacyId` != '' AND EXISTS (" +
    "  SELECT 1 FROM `posts` p WHERE p.`legacyId` = NEW.`legacyId`" +
    ") BEGIN SELECT RAISE(ABORT, 'duplicate post legacyId'); END"
  );
  create(
    "lemo_posts_legacy_unique_update",
    "CREATE TRIGGER `lemo_posts_legacy_unique_update` BEFORE UPDATE OF `legacyId` ON `posts` " +
    "WHEN NEW.`legacyId` != '' AND NEW.`legacyId` != OLD.`legacyId` AND EXISTS (" +
    "  SELECT 1 FROM `posts` p WHERE p.`legacyId` = NEW.`legacyId`" +
    ") BEGIN SELECT RAISE(ABORT, 'duplicate post legacyId'); END"
  );

  const rows = arrayOf(new DynamicModel({ name: "" }));
  app.db().newQuery("SELECT name FROM sqlite_master WHERE type = 'trigger'").all(rows);
  const actual = {};
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i] && rows[i].name) actual[String(rows[i].name)] = true;
  }
  const missing = [];
  for (let i = 0; i < expected.length; i += 1) {
    if (!actual[expected[i]]) missing.push(expected[i]);
  }
  if (missing.length) {
    throw new Error("legacyId guards missing after migration: " + missing.join(","));
  }
}, (app) => {
  const names = [];
  for (const table of ["posts", "comments", "owned_models", "virtual_collectibles", "collection_sets"]) {
    names.push("lemo_" + table + "_legacy_nonempty_insert", "lemo_" + table + "_legacy_immutable_update");
  }
  names.push("lemo_posts_legacy_unique_insert", "lemo_posts_legacy_unique_update");
  for (const name of names) {
    app.db().newQuery("DROP TRIGGER IF EXISTS `" + name + "`").execute();
  }
});
