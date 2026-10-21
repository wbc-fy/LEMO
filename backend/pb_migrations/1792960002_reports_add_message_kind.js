/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次12③：reports 集合扩展——私信举报（用户拍板 Q3：v1 接通举报全链）。
 *
 * 两处改动（1792315527 owned_models status 改值先例：fields.getByName → 赋值 → save）：
 *   1. targetKind values 全量覆盖为 ["post","comment","message"]——v0.40 select
 *      values 平铺在字段上（LESSONS §八.35③）；全量覆盖 = 天然幂等（重跑同值）；
 *   2. postId.required 放宽为 false——message 举报无所属帖子，前端写 ""。
 *      哨兵值方案（postId=targetId 之类）被否：污染字段语义且给展示层加特判。
 *
 * targetId 语义分支（前端 reports.ts 留痕）：post/comment = legacyId（前端稳定
 *   ID）；message = private_messages 行 id（私信无 legacyId，第三处豁免）。
 * 回归面：存量 post/comment 举报链恒传 postId（ReportSheet 此前只在帖详情页
 *   可打开）；required 只校验新写入，存量行不受影响。
 * down：逆操作还原 values 与 required=true。⚠️ 若 down 前已存在 message 举报行
 *   （targetKind="message"、postId=""），还原后这些行成为枚举外/空必填的存量脏行
 *   ——required/values 只校验新写入不炸存量，但展示层会按未知 kind 丢弃（zod
 *   无 .catch 的枚举拒收整行）；彻底清理需超管 /_/ 后台删行，此处留痕即可。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("reports");

  const kind = collection.fields.getByName("targetKind");
  if (kind) {
    kind.values = ["post", "comment", "message"];
  }
  const postId = collection.fields.getByName("postId");
  if (postId) {
    postId.required = false;
  }
  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("reports");

  const kind = collection.fields.getByName("targetKind");
  if (kind) {
    kind.values = ["post", "comment"];
  }
  const postId = collection.fields.getByName("postId");
  if (postId) {
    postId.required = true;
  }
  return app.save(collection);
});
