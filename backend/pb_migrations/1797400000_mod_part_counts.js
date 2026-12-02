/// <reference path="../pb_data/types.d.ts" />
/**
 * 改件作品的点赞/收藏计数列（2026-12-03，详情页底栏要显示数字，且要 1.1W 这种量级）。
 *
 * 为什么加计数列而不是每次 COUNT：
 * - 集合规则只对本人开放（隐私），游客/别人 COUNT 不到全站总数；
 * - 项目既有铁律：服务端计数一律**原子 SQL 增量**（LESSONS §八.47），不做 COUNT 派生。
 * 维护方：pb_hooks/modlikes.pb.js、modfavorites.pb.js 的 After*Success 钩子。
 *
 * 回填：按两张关系表现有行数算一次（现在都是空的，纯属把口径立正确）。
 * down：删两列（关系表不动，重新加迁移可再回填）。
 */
migrate((app) => {
  const col = app.findCollectionByNameOrId("mod_parts");
  const names = col.fields.fieldNames();
  if (names.indexOf("likeCount") === -1) {
    col.fields.add(new NumberField({ name: "likeCount" }));
  }
  if (names.indexOf("favoriteCount") === -1) {
    col.fields.add(new NumberField({ name: "favoriteCount" }));
  }
  app.save(col);

  app
    .db()
    .newQuery(
      "UPDATE mod_parts SET " +
        "likeCount = COALESCE((SELECT COUNT(*) FROM mod_part_likes l WHERE l.partId = mod_parts.id), 0), " +
        "favoriteCount = COALESCE((SELECT COUNT(*) FROM mod_part_favorites f WHERE f.partId = mod_parts.id), 0)"
    )
    .execute();
}, (app) => {
  const col = app.findCollectionByNameOrId("mod_parts");
  const names = col.fields.fieldNames();
  if (names.indexOf("likeCount") !== -1) col.fields.removeByName("likeCount");
  if (names.indexOf("favoriteCount") !== -1) col.fields.removeByName("favoriteCount");
  app.save(col);
});
