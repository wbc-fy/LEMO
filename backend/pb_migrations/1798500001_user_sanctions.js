/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-05：封禁记录与账号生命周期分离 + 数据库层封禁兜底。
 *
 * 设计：
 *   - user_sanctions 是独立的管理员审计集合；账号删除不清除处罚记录。
 *   - users.isBanned 仍是「当前是否拦截登录/写操作」的实时开关（authRule 不变）。
 *   - 回填既有 isBanned=1 用户；同时轮换 tokenKey，使历史 JWT 立即失效。
 *   - 对全部「用户可创建内容」表加 BEFORE INSERT 触发器：owner/author/sender/reporter
 *     指向的用户处于封禁期时，即使 PB 规则被绕过/未来新增写路径，也在 SQLite 层拒绝。
 *     更新侧由 Request 钩子 + token 轮换兜底（避免误伤管理员处置与 worker 回写）。
 *
 * 维护：新增带归属字段的用户内容集合时，必须在本迁移的 BAN_TABLES 中补一行；
 *   否则该集合只有规则/钩子，没有数据库层兜底。
 */
migrate((app) => {
  let col;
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

  /* 既有封禁回填：一行一个用户，保留 handle 供注册侧拦截。 */
  try {
    app.db().newQuery(
      "INSERT INTO user_sanctions (id, userId, handle, reason, until, active, createdBy, created, updated) " +
      "SELECT substr(lower(hex(randomblob(8))), 1, 15), id, handle, '迁移回填：既有封禁', bannedUntil, 1, '', " +
      "strftime('%Y-%m-%d %H:%M:%fZ','now'), strftime('%Y-%m-%d %H:%M:%fZ','now') " +
      "FROM users WHERE isBanned = 1 AND NOT EXISTS (" +
      "  SELECT 1 FROM user_sanctions s WHERE s.userId = users.id AND s.active = 1)"
    ).execute();
  } catch (e) {
    console.log("[security] user_sanctions 回填失败（不阻断迁移）: " + e);
  }

  /* 既有封禁用户的旧 JWT 立即失效；解封后重新登录即可。 */
  try {
    app.db().newQuery(
      "UPDATE users SET tokenKey = lower(hex(randomblob(25))) WHERE isBanned = 1"
    ).execute();
  } catch (e) {
    console.log("[security] 既有封禁 tokenKey 轮换失败（不阻断迁移）: " + e);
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
  for (const [table, field] of BAN_TABLES) {
    const trigger = "lemo_ban_guard_" + table + "_insert";
    try {
      app.db().newQuery("DROP TRIGGER IF EXISTS `" + trigger + "`").execute();
      app.db().newQuery(
        "CREATE TRIGGER `" + trigger + "` BEFORE INSERT ON `" + table + "` " +
        "WHEN NEW.`" + field + "` != '' AND EXISTS (" +
        "  SELECT 1 FROM users u WHERE u.id = NEW.`" + field + "` AND u.isBanned = 1" +
        "    AND (u.bannedUntil = '' OR u.bannedUntil >= strftime('%Y-%m-%d %H:%M:%fZ','now'))" +
        ") BEGIN SELECT RAISE(ABORT, 'account is banned'); END"
      ).execute();
    } catch (e) {
      console.log("[security] 封禁触发器创建失败 " + table + ": " + e);
    }
  }
}, (app) => {
  for (const table of ["posts", "comments", "user_interactions", "owned_models", "virtual_collectibles", "collection_sets", "build_sessions", "mod_parts", "shops", "follows", "private_messages", "upload_reservations", "comment_reactions", "mod_part_likes", "mod_part_favorites", "reports", "org_claims", "agent_conversations", "agent_messages", "agent_preferences"]) {
    try {
      app.db().newQuery("DROP TRIGGER IF EXISTS `lemo_ban_guard_" + table + "_insert`").execute();
    } catch (e) { /* ignore */ }
  }
  try {
    app.delete(app.findCollectionByNameOrId("user_sanctions"));
  } catch (e) { /* ignore */ }
});
