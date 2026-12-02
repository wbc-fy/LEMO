/// <reference path="../pb_data/types.d.ts" />
/**
 * 改件作品点赞（2026-12-03，概念图 05 底栏的 ♡ 需要；主分支原本只有帖子点赞）。
 *
 * 独立关系表：一行一条「人 × 作品」，唯一索引 (ownerId, partId) 防重复；
 * 计数走聚合查询（getList 的 totalItems），不在这里加冗余计数列——
 * 作品点赞量的读路径只有详情页一处，聚合成本可接受。
 *
 * 规则：读写都只对本人开放（与收藏一致）；点赞总量由前端用 totalItems 统计，
 * 不暴露"谁赞了"的名单（避免未公开的社交关系泄露）。
 *
 * 幂等；down 在无数据时删集合。
 */
migrate((app) => {
  try {
    if (app.findCollectionByNameOrId("mod_part_likes")) return;
  } catch (error) { /* 首次迁移尚无集合 */ }

  const owner = "@request.auth.id != '' && ownerId = @request.auth.id";
  const likes = new Collection({
    type: "base",
    name: "mod_part_likes",
    listRule: owner,
    viewRule: owner,
    createRule: owner,
    deleteRule: owner,
    fields: [
      { name: "ownerId", type: "text", required: true, max: 15 },
      { name: "partId", type: "text", required: true, max: 15 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_part_like_unique ON mod_part_likes(ownerId,partId)"],
  });
  likes.fields.add(new AutodateField({ name: "created", onCreate: true }));
  app.save(likes);
}, (app) => {
  const likes = app.findCollectionByNameOrId("mod_part_likes");
  if (app.findRecordsByFilter("mod_part_likes", "", "", 1, 0).length === 0) app.delete(likes);
});
