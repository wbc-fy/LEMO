/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次6①伴生：users 加 official 布尔字段 —— 「官方认证」徽章与邮箱验证解耦。
 *
 * 为什么必须解耦：PB 内置 verified 字段本义是**邮箱已验证**（批次6 开启注册门槛后，
 *   所有能登录的用户 verified 恒为 true）。而前端此前把 verified 直接映射为
 *   "官方认证"徽章（core.ts mapUserRow → u/[handle]/page.tsx、CabinetHeader.tsx）——
 *   不解耦则开邮箱验证之日 = 人人挂"已认证"徽章之时，认证语义瞬间贬值。
 *   本迁移加独立 official 字段（默认 false，仅超管在 /_/ 后台人工核验后勾选），
 *   verified 回归邮箱验证本义，前端徽章消费方全部改读 official。
 *
 * 权限：users 更新规则本就仅本人可改资料（1792343522 收紧）——普通用户 PATCH 自己
 *   时**理论上可自带 official:true**（PB 无字段级写权限，reports 迁移同款已知限制）；
 *   closed beta 接受此风险，硬化路线 = Before-update 钩子对比原值强制回落，记录在案。
 *
 * 幂等范式照 1792343519（getByName try/catch 判存在 → fields.add(new BoolField(...))）；
 *   BoolField 构造器 types.d.ts:461 查证可 new。
 * down：移除字段（已勾选的认证标记随字段丢弃——重新 up 后需超管再勾）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("users");

  let hasOfficial = true;
  try { hasOfficial = Boolean(collection.fields.getByName("official")); } catch (e) { hasOfficial = false; }
  if (!hasOfficial) collection.fields.add(new BoolField({ name: "official" }));

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("users");
  collection.fields.removeByName("official");
  return app.save(collection);
});
