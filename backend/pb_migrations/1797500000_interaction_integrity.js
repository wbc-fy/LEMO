/// <reference path="../pb_data/types.d.ts" />

/** 关系写入与改件点赞、收藏计数在同一事务完成。回填只修派生字段。 */
migrate((app) => {
  const parts = app.findCollectionByNameOrId("mod_parts");
  if (!parts.fields.getByName("commentCount")) parts.fields.add(new NumberField({ name: "commentCount" }));
  app.save(parts);

  const notifications = app.findCollectionByNameOrId("notifications");
  if (!notifications.fields.getByName("targetType")) notifications.fields.add(new TextField({ name: "targetType" }));
  app.save(notifications);

  const comments = app.findCollectionByNameOrId("comments");
  const posts = app.findCollectionByNameOrId("posts");
  for (const [name, collection] of [["postRecord", posts], ["partRecord", parts]]) {
    if (!comments.fields.getByName(name)) {
      comments.fields.add(new RelationField({ name, collectionId: collection.id, maxSelect: 1, hidden: true, cascadeDelete: true }));
    } else {
      comments.fields.getByName(name).cascadeDelete = true;
    }
  }
  const admin = "@request.auth.isAdmin = true";
  const owner = "@request.auth.id != ''";
  const visible = (target) =>
    target + ".status = 'published' || (" + owner + " && " + target + ".authorId = @request.auth.id) || " + admin;
  const readRule = "((targetType = '' || targetType = 'post') && postRecord != '' && (" + visible("postRecord") + "))" +
    " || (targetType = 'mod_part' && partRecord != '' && (" + visible("partRecord") + "))";
  comments.listRule = readRule;
  comments.viewRule = readRule;
  app.save(comments);
  app.db().newQuery(
    "UPDATE comments SET postRecord = COALESCE((SELECT MIN(id) FROM posts WHERE legacyId = comments.postId HAVING COUNT(*) = 1), '') " +
    "WHERE targetType = 'post' OR targetType = ''"
  ).execute();
  app.db().newQuery(
    "UPDATE comments SET partRecord = COALESCE((SELECT id FROM mod_parts WHERE id = comments.postId), '') WHERE targetType = 'mod_part'"
  ).execute();

  const reactions = app.findCollectionByNameOrId("comment_reactions");
  if (!reactions.fields.getByName("commentRecord")) {
    reactions.fields.add(new RelationField({ name: "commentRecord", collectionId: comments.id, maxSelect: 1, hidden: true, cascadeDelete: true }));
  } else {
    reactions.fields.getByName("commentRecord").cascadeDelete = true;
  }
  const reactionVisible = "(commentRecord.targetType = '' || commentRecord.targetType = 'post') && commentRecord.postRecord != '' && (" +
    visible("commentRecord.postRecord") + ")";
  const modReactionVisible = "commentRecord.targetType = 'mod_part' && commentRecord.partRecord != '' && (" +
    visible("commentRecord.partRecord") + ")";
  reactions.listRule = "commentRecord != '' && ((" + reactionVisible + ") || (" + modReactionVisible + "))";
  reactions.viewRule = reactions.listRule;
  app.save(reactions);
  app.db().newQuery(
    "UPDATE comment_reactions SET commentRecord = COALESCE((SELECT MIN(id) FROM comments " +
    "WHERE legacyId = comment_reactions.commentId AND postId = comment_reactions.postId HAVING COUNT(*) = 1), '')"
  ).execute();

  // 已有历史行保留。新评论在插入事务内确认目标、父楼层及评论标识唯一。
  app.db().newQuery(
    "CREATE TRIGGER lemo_comments_target_guard BEFORE INSERT ON comments WHEN " +
    "((NEW.targetType = 'post' OR NEW.targetType = '') AND NOT EXISTS " +
    "(SELECT 1 FROM posts WHERE id = NEW.postRecord AND legacyId = NEW.postId)) OR " +
    "(NEW.targetType = 'mod_part' AND NOT EXISTS (SELECT 1 FROM mod_parts WHERE id = NEW.partRecord AND id = NEW.postId)) OR " +
    "NEW.targetType NOT IN ('', 'post', 'mod_part') OR " +
    "(NEW.parentId != '' AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.parentId AND c.postId = NEW.postId " +
    "AND c.parentId = '' AND COALESCE(NULLIF(c.targetType, ''), 'post') = COALESCE(NULLIF(NEW.targetType, ''), 'post'))) OR " +
    "EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.legacyId) " +
    "BEGIN SELECT RAISE(ABORT, '评论目标或标识无效'); END"
  ).execute();

  for (const [table, field] of [["mod_part_likes", "likeCount"], ["mod_part_favorites", "favoriteCount"]]) {
    const interaction = app.findCollectionByNameOrId(table);
    interaction.indexes = [...interaction.indexes, "CREATE INDEX idx_" + table + "_part ON " + table + " (partId)"];
    app.save(interaction);
    app.db().newQuery("CREATE TRIGGER lemo_" + table + "_insert AFTER INSERT ON " + table +
      " BEGIN UPDATE mod_parts SET " + field + " = COALESCE(" + field + ", 0) + 1 WHERE id = NEW.partId; END").execute();
    app.db().newQuery("CREATE TRIGGER lemo_" + table + "_referents BEFORE INSERT ON " + table +
      " WHEN NOT EXISTS (SELECT 1 FROM mod_parts WHERE id = NEW.partId) OR NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.ownerId)" +
      " BEGIN SELECT RAISE(ABORT, '改件或用户不存在'); END").execute();
    app.db().newQuery("CREATE TRIGGER lemo_" + table + "_immutable BEFORE UPDATE OF partId, ownerId ON " + table +
      " WHEN NEW.partId != OLD.partId OR NEW.ownerId != OLD.ownerId" +
      " BEGIN SELECT RAISE(ABORT, '互动归属不可修改'); END").execute();
    app.db().newQuery("CREATE TRIGGER lemo_" + table + "_delete AFTER DELETE ON " + table +
      " BEGIN UPDATE mod_parts SET " + field + " = MAX(COALESCE(" + field + ", 0) - 1, 0) WHERE id = OLD.partId; END").execute();
    app.db().newQuery("UPDATE mod_parts SET " + field + " = (SELECT COUNT(*) FROM " + table + " WHERE partId = mod_parts.id)").execute();
  }

  app.db().newQuery("UPDATE mod_parts SET commentCount = (SELECT COUNT(*) FROM comments WHERE targetType = 'mod_part' AND postId = mod_parts.id)").execute();
  app.db().newQuery("UPDATE posts SET repliesCount = (SELECT COUNT(*) FROM comments WHERE (targetType = 'post' OR targetType = '') AND postRecord = posts.id)").execute();
}, (app) => {
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_comments_target_guard").execute();
  for (const table of ["mod_part_likes", "mod_part_favorites"]) {
    app.db().newQuery("DROP TRIGGER IF EXISTS lemo_" + table + "_insert").execute();
    for (const suffix of ["delete", "referents", "immutable"]) {
      app.db().newQuery("DROP TRIGGER IF EXISTS lemo_" + table + "_" + suffix).execute();
    }
    const interaction = app.findCollectionByNameOrId(table);
    interaction.indexes = interaction.indexes.filter((index) => !String(index).includes("idx_" + table + "_part"));
    app.save(interaction);
  }
  const comments = app.findCollectionByNameOrId("comments");
  comments.listRule = "";
  comments.viewRule = "";
  for (const name of ["postRecord", "partRecord"]) comments.fields.getByName(name).cascadeDelete = false;
  app.save(comments);

  const reactions = app.findCollectionByNameOrId("comment_reactions");
  reactions.listRule = "";
  reactions.viewRule = "";
  reactions.fields.getByName("commentRecord").cascadeDelete = false;
  app.save(reactions);

  // 保留已写入的关系、通知目标与评论计数列，支持无损向前修复。
});
