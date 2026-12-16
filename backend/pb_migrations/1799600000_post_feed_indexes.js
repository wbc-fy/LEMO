// 等值过滤列在前，排序列与分页查询一致。同时间的帖子按记录 ID 稳定续页。
const feedIndexes = [
  ["idx_posts_feed_reply", "status,isAd,pinned DESC,lastReplyTime DESC,id"],
  ["idx_posts_feed_new", "status,isAd,pinned DESC,time DESC,id"],
  ["idx_posts_search_time", "status,isAd,time DESC,id"],
  ["idx_posts_plaza_time", "status,featured,time DESC,id"],
];

migrate((app) => {
  const posts = app.findCollectionByNameOrId("posts");
  for (const [name, columns] of feedIndexes) posts.addIndex(name, false, columns, "");
  app.save(posts);
}, (app) => {
  const posts = app.findCollectionByNameOrId("posts");
  for (const [name] of feedIndexes) posts.removeIndex(name);
  app.save(posts);
});
