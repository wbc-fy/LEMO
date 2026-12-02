/// <reference path="../pb_data/types.d.ts" />
/**
 * 评论目标类型（2026-12-03）：`comments.targetType` 区分「帖子评论」与「改件作品评论」。
 *
 * 为什么不再新建一张评论集合：评论的读取/写入/删除权限规则、楼层字段、举报处置、
 * 后台巡查全都挂在 comments 上；再开一张表等于把这套规则复制一遍，之后必然漂移。
 * 所以共用一张表，用 targetType 分流：
 *   - `post`     （缺省；存量行回填成这个值）——帖子评论，postId 存帖子 legacyId；
 *   - `mod_part` ——改件作品评论，postId 存改件记录的 id（/mod-parts/[id] 的同一串）。
 *
 * 查询侧兼容：迁移前写入的存量行 targetType 是空串，帖子侧查询把 `''` 与 `'post'`
 * 一并算作帖子评论（见 src/lib/api/posts/comments.ts 的 targetFilter），
 * 所以本迁移的回填只是把数据规范化，不依赖它才能读。
 *
 * 幂等：字段按 fieldNames 判重、索引按 marker 判重。
 * down：删索引与列（已写入的改件评论会失去目标标识——回退前先确认没有线上改件评论）。
 */

const INDEX_MARKER = "idx_comments_target";

migrate((app) => {
  const col = app.findCollectionByNameOrId("comments");

  if (col.fields.fieldNames().indexOf("targetType") === -1) {
    col.fields.add(new TextField({ name: "targetType" }));
  }

  let hasIndex = false;
  for (let i = 0; i < col.indexes.length; i++) {
    if (String(col.indexes[i]).indexOf(INDEX_MARKER) !== -1) {
      hasIndex = true;
      break;
    }
  }
  if (!hasIndex) {
    col.indexes = col.indexes.concat([
      "CREATE INDEX `" + INDEX_MARKER + "` ON `comments` (`targetType`, `postId`)",
    ]);
  }

  app.save(col);

  // 回填：存量行都是帖子评论（空串与 NULL 都归一成 post）
  app
    .db()
    .newQuery("UPDATE comments SET targetType = 'post' WHERE targetType = '' OR targetType IS NULL")
    .execute();
}, (app) => {
  const col = app.findCollectionByNameOrId("comments");

  const kept = [];
  for (let i = 0; i < col.indexes.length; i++) {
    if (String(col.indexes[i]).indexOf(INDEX_MARKER) === -1) kept.push(col.indexes[i]);
  }
  col.indexes = kept;
  if (col.fields.fieldNames().indexOf("targetType") !== -1) {
    col.fields.removeByName("targetType");
  }

  app.save(col);
});
