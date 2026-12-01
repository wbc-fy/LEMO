/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  try {
    if (app.findCollectionByNameOrId("mod_part_favorites")) return;
  } catch (error) { /* 首次迁移尚无集合 */ }
  const owner = "@request.auth.id != '' && ownerId = @request.auth.id";
  const favorites = new Collection({
    type: "base", name: "mod_part_favorites",
    listRule: owner, viewRule: owner, createRule: owner, deleteRule: owner,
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
