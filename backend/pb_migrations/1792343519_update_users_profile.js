/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次2 用户体系：users（auth 集合）补资料字段
 *   - handle (text，选填)：公开主页路由键 /u/[handle]；
 *       唯一性用偏唯一索引保证（WHERE handle != ''，仿 PB 对 email 的做法，允许多个空值），
 *       格式（小写字母数字下划线、长度）由前端注册表单 zod 把关（不引 pb_hooks，保持简单）
 *   - bio (text，选填)：个人简介
 *   - avatarStyle (json)：存前端 CoverStyle（{gradient:[string,string], emoji?}）；
 *       与内置 avatar(file) 字段并存不冲突——批次3 接真实图片上传时前端可优先 url/file、回落 avatarStyle
 * 幂等：字段已存在则跳过；索引按 marker 子串判重。superusers 不动。serve 启动自动执行。
 *
 * JSVM API 以 backend/pb_data/types.d.ts 为准：
 *   TextField/JSONField 构造器、fields.getByName/add/removeByName、
 *   Collection.indexes 是 JSONArray<string>（extends Array，可遍历/重新赋值）、app.save。
 */

// 幂等加索引：读出现有 indexes → 按 marker 判重 → 重新赋值（保留 PB 内置索引）
function ensureIndex(collection, marker, sql) {
  const idx = [];
  for (let i = 0; i < collection.indexes.length; i++) idx.push(String(collection.indexes[i]));
  let has = false;
  for (let i = 0; i < idx.length; i++) {
    if (idx[i].indexOf(marker) !== -1) { has = true; break; }
  }
  if (!has) idx.push(sql);
  collection.indexes = idx;
}

migrate((app) => {
  const collection = app.findCollectionByNameOrId("users");

  // 1) handle（text，选填；唯一性走下面的偏唯一索引）
  let hasHandle = true;
  try { hasHandle = Boolean(collection.fields.getByName("handle")); } catch (e) { hasHandle = false; }
  if (!hasHandle) collection.fields.add(new TextField({ name: "handle" }));

  // 2) bio（text，选填）
  let hasBio = true;
  try { hasBio = Boolean(collection.fields.getByName("bio")); } catch (e) { hasBio = false; }
  if (!hasBio) collection.fields.add(new TextField({ name: "bio" }));

  // 3) avatarStyle（json，存 CoverStyle）
  let hasAvatarStyle = true;
  try { hasAvatarStyle = Boolean(collection.fields.getByName("avatarStyle")); } catch (e) { hasAvatarStyle = false; }
  if (!hasAvatarStyle) collection.fields.add(new JSONField({ name: "avatarStyle" }));

  // 4) handle 偏唯一索引（WHERE handle != ''，允许多个空 handle；非空则唯一）
  ensureIndex(
    collection,
    "idx_users_handle",
    "CREATE UNIQUE INDEX `idx_users_handle` ON `users` (`handle`) WHERE `handle` != ''"
  );

  return app.save(collection);
}, (app) => {
  // down：移除三字段 + handle 唯一索引（best-effort；已写入的资料数据随字段删除丢弃）
  const collection = app.findCollectionByNameOrId("users");
  collection.fields.removeByName("handle");
  collection.fields.removeByName("bio");
  collection.fields.removeByName("avatarStyle");
  const kept = [];
  for (let i = 0; i < collection.indexes.length; i++) {
    if (String(collection.indexes[i]).indexOf("idx_users_handle") === -1) kept.push(String(collection.indexes[i]));
  }
  collection.indexes = kept;
  return app.save(collection);
})
