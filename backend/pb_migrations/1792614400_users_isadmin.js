/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次7①：users 加 isAdmin 布尔字段（运营管理员标记）。
 *
 * 背景：PB 自带 /_/ 后台纯英文无汉化，运营不顺手 → 前端自建 /admin 中文运营后台。
 *   管理员身份 = 站内普通账号打 isAdmin 标记（超管凭据绝不进浏览器）。规则放宽见
 *   1792614401，字段级提权保护见 pb_hooks/guard.pb.js。
 *
 * 授予途径：① setup.mjs 步骤6 按 env ADMIN_USER_EMAIL 幂等标记（超管 token，guard 豁免）；
 *   ② 现有管理员在 /admin 用户管理面板指认（guard 放行 admin 改 isAdmin）；
 *   ③ 超管在 /_/ 直接勾。demo 账号永不 isAdmin（DEMO_PROFILE 不含此字段）。
 *
 * 幂等范式照 1792528008（official 字段）：hasField try/catch 判定 → fields.add → app.save。
 * BoolField 构造器 types.d.ts 查证可 new（1792528008 同款）。
 * down：移除字段（已标记者丢标记；重跑 setup 步骤6 或 /_/ 可恢复）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("users");
  let has = true;
  try { has = Boolean(collection.fields.getByName("isAdmin")); } catch (e) { has = false; }
  if (!has) collection.fields.add(new BoolField({ name: "isAdmin" }));
  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("users");
  try { collection.fields.removeByName("isAdmin"); } catch (e) { /* 已不存在 */ }
  return app.save(collection);
});
