/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次5③：通知聚合去重前置——notifications 加 actorId 列 + 聚合查询复合索引。
 *
 * 背景（批次4 登记 backlog，notifier.pb.js 头注释）：通知不去重，反复关注/取关、
 *   点赞/取消再点赞会产生多条同语义通知。批次5 改为服务端聚合：同
 *   (ownerId, kind, actorId, postId) 已有行则刷新 time（bump 到顶部）而不新建。
 *   聚合键需要可靠的 actor 标识——actorName 可改名不能当键，故补 actorId 列
 *   （钩子写通知时一并写入；comment 类不聚合但仍写 actorId 备查）。
 *
 * 存量行 actorId=""：批次4 生成的 srv_ 行没存 actor，无法回填（源行可反查但
 *   演示库行数少、收益低，注释留痕）——旧行不参与聚合（查聚合键时空串永不匹配
 *   真实 actorId），新事件正常建行，无破坏。
 * 索引：(ownerId,kind,actorId) 非唯一——聚合 findFirstRecordByFilter 的查询前缀；
 *   postId 是第四键但选择列进索引收益递减（演示规模），filter 内直接匹配。
 * down：删列删索引（已写入的 actorId 数据随列丢弃）。
 */

const INDEX_MARKER = "idx_notifications_owner_kind_actor";

function readIndexes(collection) {
  const arr = [];
  for (let i = 0; i < collection.indexes.length; i++) arr.push(String(collection.indexes[i]));
  return arr;
}

function hasMarker(arr, marker) {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].indexOf(marker) !== -1) return true;
  }
  return false;
}

migrate((app) => {
  const col = app.findCollectionByNameOrId("notifications");

  // 1) actorId 列（幂等：已有则跳过，范式同 1792441601）
  const names = col.fields.fieldNames();
  if (names.indexOf("actorId") === -1) {
    col.fields.add(new TextField({ name: "actorId" }));
  }

  // 2) 聚合查询复合索引（幂等：marker 判重）
  const idx = readIndexes(col);
  if (!hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.concat([
      "CREATE INDEX `" + INDEX_MARKER + "` ON `notifications` (`ownerId`,`kind`,`actorId`)",
    ]);
  }

  app.save(col);
}, (app) => {
  const col = app.findCollectionByNameOrId("notifications");
  const idx = readIndexes(col);
  if (hasMarker(idx, INDEX_MARKER)) {
    col.indexes = idx.filter((sql) => sql.indexOf(INDEX_MARKER) === -1);
  }
  // removeByName 对不存在字段 do-nothing，天然安全（范式同 1792343518 down）
  col.fields.removeByName("actorId");
  app.save(col);
});
