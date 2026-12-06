/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-05（第二轮复审修订）：封禁记录、tokenKey 与账号状态同事务。
 *
 * 关键变化（2026-12-07 第二轮）：
 *   - users 的 ban/unban 状态变化由 SQLite 触发器原子完成：
 *       isBanned/bannedUntil 更新 + tokenKey 轮换 + user_sanctions active/until
 *     在同一事务内，超管直接 PATCH、管理员路由、内部 app.save 都覆盖；
 *     不再依赖 hook 的“先查后写”，避免超管 early-return 漏副作用。
 *   - 临时封禁到期由 cron 清 isBanned/bannedUntil，unban 触发器关闭处罚；
 *     永久封禁使用 2099 哨兵（bannedUntil 非空且远期）。
 *   - 内容表的 BEFORE INSERT 封禁触发器保留；更新侧由 tokenKey 轮换 +
 *     Request 钩子（PR #100）双重兜底。
 *   - 迁移不再吞异常：回填、轮换、每一条触发器创建失败都会让迁移失败；
 *     最后逐一核对预期触发器存在，缺一即抛错。
 *
 * 维护：新增带归属字段的用户内容集合时，必须在本迁移的 BAN_TABLES 中补一行；
 *   新增 users 封禁副作用必须补进 EXPECTED_TRIGGERS。
 */
migrate((app) => {
  let col = null;
  try {
    col = app.findCollectionByNameOrId("user_sanctions");
  } catch (e) {
    col = new Collection({
      type: "base",
      name: "user_sanctions",
      listRule: "@request.auth.isAdmin = true",
      viewRule: "@request.auth.isAdmin = true",
      createRule: "@request.auth.isAdmin = true",
      updateRule: "@request.auth.isAdmin = true",
      deleteRule: "@request.auth.isAdmin = true",
      fields: [
        { name: "userId", type: "text", required: true, max: 20 },
        { name: "handle", type: "text", max: 100 },
        { name: "reason", type: "text", max: 500 },
        { name: "until", type: "text", max: 40 },
        { name: "active", type: "bool" },
        { name: "createdBy", type: "text", max: 20 },
      ],
      indexes: [
        "CREATE INDEX `idx_user_sanctions_user` ON `user_sanctions` (`userId`)",
        "CREATE INDEX `idx_user_sanctions_handle_active` ON `user_sanctions` (`handle`, `active`)",
      ],
    });
    col.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    col.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(col);
  }

  const BAN_TABLES = [
    ["posts", "authorId"],
    ["comments", "authorId"],
    ["user_interactions", "ownerId"],
    ["owned_models", "ownerId"],
    ["virtual_collectibles", "ownerId"],
    ["collection_sets", "ownerId"],
    ["build_sessions", "ownerId"],
    ["mod_parts", "authorId"],
    ["shops", "ownerId"],
    ["follows", "ownerId"],
    ["private_messages", "senderId"],
    ["upload_reservations", "ownerId"],
    ["comment_reactions", "ownerId"],
    ["mod_part_likes", "ownerId"],
    ["mod_part_favorites", "ownerId"],
    ["reports", "reporterId"],
    ["org_claims", "userId"],
    ["agent_conversations", "ownerId"],
    ["agent_messages", "ownerId"],
    ["agent_preferences", "ownerId"],
  ];
  const EXPECTED_TRIGGERS = [];

  /* 既有封禁回填：一行一个用户，保留 handle 供注册侧拦截。失败即迁移失败。 */
  app.db().newQuery(
    "INSERT INTO user_sanctions (id, userId, handle, reason, until, active, createdBy, created, updated) " +
    "SELECT substr(lower(hex(randomblob(8))), 1, 15), id, handle, '迁移回填：既有封禁', bannedUntil, 1, '', " +
    "strftime('%Y-%m-%d %H:%M:%fZ','now'), strftime('%Y-%m-%d %H:%M:%fZ','now') " +
    "FROM users WHERE isBanned = 1 AND NOT EXISTS (" +
    "  SELECT 1 FROM user_sanctions s WHERE s.userId = users.id AND s.active = 1)"
  ).execute();

  /* 既有封禁用户的旧 JWT 立即失效；解封后重新登录即可。失败即迁移失败。 */
  app.db().newQuery(
    "UPDATE users SET tokenKey = lower(hex(randomblob(25))) WHERE isBanned = 1"
  ).execute();

  /* users 封禁/解封副作用：与 users 更新同一 SQLite 事务。 */
  const USERS_BAN_INSERT = "lemo_user_ban_after_insert";
  const USERS_BAN_UPDATE = "lemo_user_ban_after_update";
  const USERS_UNBAN_UPDATE = "lemo_user_unban_after_update";

  app.db().newQuery("DROP TRIGGER IF EXISTS `" + USERS_BAN_INSERT + "`").execute();
  app.db().newQuery(
    "CREATE TRIGGER `" + USERS_BAN_INSERT + "` AFTER INSERT ON `users` " +
    "WHEN NEW.isBanned = 1 BEGIN " +
    "  UPDATE users SET tokenKey = lower(hex(randomblob(25))) WHERE id = NEW.id; " +
    "  INSERT INTO user_sanctions (id, userId, handle, reason, until, active, createdBy, created, updated) " +
    "  SELECT substr(lower(hex(randomblob(8))), 1, 15), NEW.id, NEW.handle, '数据库触发器：封禁', NEW.bannedUntil, 1, '', " +
    "    strftime('%Y-%m-%d %H:%M:%fZ','now'), strftime('%Y-%m-%d %H:%M:%fZ','now') " +
    "  WHERE NOT EXISTS (SELECT 1 FROM user_sanctions WHERE userId = NEW.id AND active = 1); " +
    "END"
  ).execute();
  EXPECTED_TRIGGERS.push(USERS_BAN_INSERT);

  app.db().newQuery("DROP TRIGGER IF EXISTS `" + USERS_BAN_UPDATE + "`").execute();
  app.db().newQuery(
    "CREATE TRIGGER `" + USERS_BAN_UPDATE + "` AFTER UPDATE OF isBanned, bannedUntil ON `users` " +
    "WHEN NEW.isBanned = 1 AND (OLD.isBanned != 1 OR OLD.bannedUntil != NEW.bannedUntil) BEGIN " +
    "  UPDATE users SET tokenKey = lower(hex(randomblob(25))) WHERE id = NEW.id; " +
    "  UPDATE user_sanctions SET handle = NEW.handle, until = NEW.bannedUntil, active = 1, " +
    "    updated = strftime('%Y-%m-%d %H:%M:%fZ','now') " +
    "    WHERE userId = NEW.id AND active = 1; " +
    "  INSERT INTO user_sanctions (id, userId, handle, reason, until, active, createdBy, created, updated) " +
    "  SELECT substr(lower(hex(randomblob(8))), 1, 15), NEW.id, NEW.handle, '数据库触发器：封禁', NEW.bannedUntil, 1, '', " +
    "    strftime('%Y-%m-%d %H:%M:%fZ','now'), strftime('%Y-%m-%d %H:%M:%fZ','now') " +
    "  WHERE NOT EXISTS (SELECT 1 FROM user_sanctions WHERE userId = NEW.id AND active = 1); " +
    "END"
  ).execute();
  EXPECTED_TRIGGERS.push(USERS_BAN_UPDATE);

  app.db().newQuery("DROP TRIGGER IF EXISTS `" + USERS_UNBAN_UPDATE + "`").execute();
  app.db().newQuery(
    "CREATE TRIGGER `" + USERS_UNBAN_UPDATE + "` AFTER UPDATE OF isBanned ON `users` " +
    "WHEN OLD.isBanned = 1 AND NEW.isBanned != 1 BEGIN " +
    "  UPDATE user_sanctions SET active = 0, updated = strftime('%Y-%m-%d %H:%M:%fZ','now') " +
    "    WHERE userId = NEW.id AND active = 1; " +
    "END"
  ).execute();
  EXPECTED_TRIGGERS.push(USERS_UNBAN_UPDATE);

  for (const [table, field] of BAN_TABLES) {
    const trigger = "lemo_ban_guard_" + table + "_insert";
    app.db().newQuery("DROP TRIGGER IF EXISTS `" + trigger + "`").execute();
    app.db().newQuery(
      "CREATE TRIGGER `" + trigger + "` BEFORE INSERT ON `" + table + "` " +
      "WHEN NEW.`" + field + "` != '' AND EXISTS (" +
      "  SELECT 1 FROM users u WHERE u.id = NEW.`" + field + "` AND u.isBanned = 1" +
      "    AND (u.bannedUntil = '' OR u.bannedUntil >= strftime('%Y-%m-%d %H:%M:%fZ','now'))" +
      ") BEGIN SELECT RAISE(ABORT, 'account is banned'); END"
    ).execute();
    EXPECTED_TRIGGERS.push(trigger);
  }

  /* 新增触发器后逐一核对；少一条立即让迁移失败，绝不带缺口继续启动。 */
  const rows = arrayOf(new DynamicModel({ name: "" }));
  app.db().newQuery("SELECT name FROM sqlite_master WHERE type = 'trigger'").all(rows);
  const actual = {};
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i] && rows[i].name) actual[String(rows[i].name)] = true;
  }
  const missing = [];
  for (let i = 0; i < EXPECTED_TRIGGERS.length; i += 1) {
    if (!actual[EXPECTED_TRIGGERS[i]]) missing.push(EXPECTED_TRIGGERS[i]);
  }
  if (missing.length) {
    throw new Error("security triggers missing after migration: " + missing.join(","));
  }
}, (app) => {
  for (const table of ["posts", "comments", "user_interactions", "owned_models", "virtual_collectibles", "collection_sets", "build_sessions", "mod_parts", "shops", "follows", "private_messages", "upload_reservations", "comment_reactions", "mod_part_likes", "mod_part_favorites", "reports", "org_claims", "agent_conversations", "agent_messages", "agent_preferences"]) {
    try {
      app.db().newQuery("DROP TRIGGER IF EXISTS `lemo_ban_guard_" + table + "_insert`").execute();
    } catch (e) { /* rollback best-effort */ }
  }
  for (const trigger of ["lemo_user_ban_after_insert", "lemo_user_ban_after_update", "lemo_user_unban_after_update"]) {
    try {
      app.db().newQuery("DROP TRIGGER IF EXISTS `" + trigger + "`").execute();
    } catch (e) { /* rollback best-effort */ }
  }
  try {
    app.delete(app.findCollectionByNameOrId("user_sanctions"));
  } catch (e) { /* rollback best-effort */ }
});
