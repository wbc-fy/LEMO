/// <reference path="../pb_data/types.d.ts" />
/**
 * 改件收藏（2026-12-03，改件详情页 1:1 复刻指南 05 的「收藏」动作需要）。
 *
 * 独立集合而不是往 mod_parts 里塞数组：收藏是「人 × 作品」的关系，一行一条；
 * 唯一索引 (ownerId, partId) 保证重复点收藏不会写出两行。
 *
 * 规则：读写都只对本人开放（ownerId = 请求者），列表规则同样收窄——
 * 游客与别人都读不到我的收藏，聚合计数不在这里做（页面只显示自己的收藏状态）。
 *
 * 幂等：集合已存在直接返回（重复执行迁移不会报错）。
 * down：没有收藏数据时才删集合（有数据保留，旧界面不调用该集合）。
 */
migrate((app) => {
  try {
    if (app.findCollectionByNameOrId("mod_part_favorites")) return;
  } catch (error) { /* 首次迁移尚无集合 */ }

  const owner = "@request.auth.id != '' && ownerId = @request.auth.id";
  const favorites = new Collection({
    type: "base",
    name: "mod_part_favorites",
    listRule: owner,
    viewRule: owner,
    createRule: owner,
    deleteRule: owner,
    fields: [
      { name: "ownerId", type: "text", required: true, max: 15 },
      { name: "partId", type: "text", required: true, max: 15 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_part_favorite_unique ON mod_part_favorites(ownerId,partId)"],
  });
  favorites.fields.add(new AutodateField({ name: "created", onCreate: true }));
  app.save(favorites);
}, (app) => {
  const favorites = app.findCollectionByNameOrId("mod_part_favorites");
  // 有用户收藏后保留数据，旧界面不会调用该集合。
  if (app.findRecordsByFilter("mod_part_favorites", "", "", 1, 0).length === 0) app.delete(favorites);
});
