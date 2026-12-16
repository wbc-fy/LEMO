/// <reference path="../pb_data/types.d.ts" />
// 仅索引当前公开作品，分别服务个人成长和近两周运营统计。
migrate(app => {
  const posts = app.findCollectionByNameOrId("posts");
  posts.addIndex("idx_public_author_growth", false, "authorId", "status='published' AND isAd=0");
  posts.addIndex("idx_public_day_author", false, "created,authorId", "status='published' AND isAd=0");
  app.save(posts);
  const devices = app.findCollectionByNameOrId("push_devices");
  devices.addIndex("idx_push_expiry", false, "expires", "");
  app.save(devices);
}, app => {
  const devices = app.findCollectionByNameOrId("push_devices");
  devices.removeIndex("idx_push_expiry");
  app.save(devices);
  const posts = app.findCollectionByNameOrId("posts");
  posts.removeIndex("idx_public_author_growth");
  posts.removeIndex("idx_public_day_author");
  app.save(posts);
});
