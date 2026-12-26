/// <reference path="../pb_data/types.d.ts" />
// 只覆盖公开笔记和公开喜欢。改件看板按作者过滤并扫描日期区间。
migrate((app) => {
  for (const [table, name, fields, where] of [
    ["mod_event_days", "idx_mod_days_author_day", "authorId, dayKey", ""],
    ["posts", "idx_author_public_notes", "authorId, created DESC, id", "status='published'"],
    ["user_interactions", "idx_owner_public_likes", "ownerId, created DESC, id", "kind='like'"],
  ]) {
    const c = app.findCollectionByNameOrId(table);
    c.addIndex(name, false, fields, where);
    app.save(c);
  }
}, (app) => {
  for (const [table, name] of [
    ["mod_event_days", "idx_mod_days_author_day"],
    ["posts", "idx_author_public_notes"],
    ["user_interactions", "idx_owner_public_likes"],
  ]) {
    const c = app.findCollectionByNameOrId(table);
    c.removeIndex(name);
    app.save(c);
  }
});
