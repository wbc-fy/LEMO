/// <reference path="../pb_data/types.d.ts" />

// 模型库公开，以 kits 的记录 ID 绑定。原有帖子与作品继续沿用各自的可见规则。
migrate((app) => {
  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.add(new RelationField({
    name: "kitRecord", collectionId: app.findCollectionByNameOrId("kits").id,
    maxSelect: 1, hidden: true, cascadeDelete: true,
  }));
  const reactions = app.findCollectionByNameOrId("comment_reactions");
  for (const [col, prefix] of [[comments, ""], [reactions, "commentRecord."]]) {
    col.listRule += " || (" + prefix + "targetType = 'kit' && " + prefix + "kitRecord != '')";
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
    "NEW.targetType NOT IN ('', 'post', 'mod_part', 'kit') OR " +
    "(NEW.parentId != '' AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.parentId AND c.postId = NEW.postId " +
    "AND c.parentId = '' AND COALESCE(NULLIF(c.targetType, ''), 'post') = COALESCE(NULLIF(NEW.targetType, ''), 'post'))) OR " +
    "EXISTS (SELECT 1 FROM comments c WHERE c.legacyId = NEW.legacyId) " +
    "BEGIN SELECT RAISE(ABORT, '评论目标或标识无效'); END"
  ).execute();
}, (app) => {
  if (app.findRecordsByFilter("comments", "targetType='kit'", "", 1, 0).length) {
    throw new Error("已存在模型讨论，请先备份并处理后再回退");
  }
  app.db().newQuery("DROP TRIGGER IF EXISTS lemo_comments_target_guard").execute();
  for (const name of ["comment_reactions", "comments"]) {
    const col = app.findCollectionByNameOrId(name);
    col.listRule = col.listRule.slice(0, col.listRule.lastIndexOf(" || ("));
    col.viewRule = col.listRule;
    if (name === "comments") col.fields.removeByName("kitRecord");
    app.save(col);
  }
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
});
