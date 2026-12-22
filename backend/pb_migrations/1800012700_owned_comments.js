/// <reference path="../pb_data/types.d.ts" />
// 每条公开实体藏品有独立讨论。用真实行 ID 绑定，重建同名藏品不继承旧留言。
migrate((app) => {
  const models = app.findCollectionByNameOrId("owned_models");
  models.fields.add(new BoolField({ name: "commentsClosed" }));
  app.save(models);
  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.add(new RelationField({
    name: "ownedRecord", collectionId: models.id, hidden: true, maxSelect: 1, cascadeDelete: true,
  }));
  comments.deleteRule = "(" + comments.deleteRule + ") || (targetType = 'owned' && @request.auth.id != '' && ownedRecord.ownerId = @request.auth.id)";
  for (const [col, prefix] of [[comments, ""], [app.findCollectionByNameOrId("comment_reactions"), "commentRecord."]]) {
    col.listRule += " || (" + prefix + "targetType = 'owned' && " + prefix + "ownedRecord != '')";
    col.viewRule = col.listRule;
    app.save(col);
  }
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_comments_target_guard").execute();
  app.db().newQuery(
    "CREATE TRIGGER lemo_comments_target_guard BEFORE INSERT ON comments WHEN " +
    "((NEW.targetType = 'post' OR NEW.targetType = '') AND NOT EXISTS " +
    "(SELECT 1 FROM posts WHERE id = NEW.postRecord AND legacyId = NEW.postId)) OR " +
    "(NEW.targetType = 'mod_part' AND NOT EXISTS (SELECT 1 FROM mod_parts WHERE id = NEW.partRecord AND id = NEW.postId AND status = 'published')) OR " +
    "(NEW.targetType = 'kit' AND NOT EXISTS (SELECT 1 FROM kits WHERE id = NEW.kitRecord AND id = NEW.postId)) OR " +
    "(NEW.targetType = 'owned' AND NOT EXISTS (SELECT 1 FROM owned_models WHERE id = NEW.ownedRecord AND id = NEW.postId AND commentsClosed = 0)) OR " +
    "NEW.targetType NOT IN ('', 'post', 'mod_part', 'kit', 'owned') OR " +
    "(NEW.parentId != '' AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.parentId AND c.postId = NEW.postId " +
    "AND c.parentId = '' AND COALESCE(NULLIF(c.targetType, ''), 'post') = COALESCE(NULLIF(NEW.targetType, ''), 'post'))) OR " +
    "EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.legacyId) " +
    "BEGIN SELECT RAISE(ABORT, '评论目标或标识无效'); END"
  ).execute();
}, (app) => {
  if (app.findRecordsByFilter("comments", "targetType='owned'", "", 1, 0).length) {
    throw new Error("请先备份并处理藏品留言再回退");
  }
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_comments_target_guard").execute();
  for (const name of ["comment_reactions", "comments"]) {
    const col = app.findCollectionByNameOrId(name);
    col.listRule = col.listRule.slice(0, col.listRule.lastIndexOf(" || ("));
    col.viewRule = col.listRule;
    if (name === "comments") {
      col.deleteRule = col.deleteRule.slice(1, col.deleteRule.lastIndexOf(") || (targetType = 'owned'"));
      col.fields.removeByName("ownedRecord");
    }
    app.save(col);
  }
  const models = app.findCollectionByNameOrId("owned_models");
  models.fields.removeByName("commentsClosed");
  app.save(models);
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_comments_target_guard").execute();
  app.db().newQuery(
    "CREATE TRIGGER lemo_comments_target_guard BEFORE INSERT ON comments WHEN " +
    "((NEW.targetType = 'post' OR NEW.targetType = '') AND NOT EXISTS " +
    "(SELECT 1 FROM posts WHERE id = NEW.postRecord AND legacyId = NEW.postId)) OR " +
    "(NEW.targetType = 'mod_part' AND NOT EXISTS (SELECT 1 FROM mod_parts WHERE id = NEW.partRecord AND id = NEW.postId AND status = 'published')) OR " +
    "(NEW.targetType = 'kit' AND NOT EXISTS (SELECT 1 FROM kits WHERE id = NEW.kitRecord AND id = NEW.postId)) OR " +
    "NEW.targetType NOT IN ('', 'post', 'mod_part', 'kit') OR " +
    "(NEW.parentId != '' AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.parentId AND c.postId = NEW.postId " +
    "AND c.parentId = '' AND COALESCE(NULLIF(c.targetType, ''), 'post') = COALESCE(NULLIF(NEW.targetType, ''), 'post'))) OR " +
    "EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.legacyId) " +
    "BEGIN SELECT RAISE(ABORT, '评论目标或标识无效'); END"
  ).execute();
});
