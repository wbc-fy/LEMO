/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-17 推广期注册形态（王睿令）：暂停邮箱验证、邮箱选填、用户名(handle)+密码即可注册。
 *   - authRule 去掉 verified 子句，**保留封禁子句**（1792614402 高危项纪律：写错锁死全站登录）；
 *   - email 字段 required=false（选填；填了仍可走验证/找回，requestPasswordReset 不变）；
 *   - passwordAuth.identityFields 加 handle → 登录可用 handle 或 email；
 *     ⚠ handle 是偏唯一索引（WHERE handle != ''），PB 文档口径「单列 UNIQUE 索引」；
 *     **8091 实测接受偏索引**：无邮箱建号 200 / handle 登录 200 / email 登录 200 /
 *     request-password-reset 204 / 探针自删 204（2026-11-17 候选 A 矩阵全绿）。
 *   - Turnstile人机验证不动（只挂注册视图，服务端 /api/turnstile/verify 判定权不变）。
 *   幂等：三项目标值已就位即跳过。down 完整还原验证门槛（推广期结束可回滚）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("users");
  } catch (e) {
    return;
  }
  const TARGET_RULE = "(isBanned != true || bannedUntil < @now)";
  let changed = false;
  if (collection.authRule !== TARGET_RULE) {
    collection.authRule = TARGET_RULE;
    changed = true;
  }
  const emailF = collection.fields.getByName("email");
  if (emailF && emailF.required) {
    emailF.required = false;
    changed = true;
  }
  const pa = collection.passwordAuth;
  if (pa && (pa.identityFields || []).join(",") !== "email,handle") {
    pa.identityFields = ["email", "handle"];
    changed = true;
  }
  if (changed) app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("users");
  } catch (e) {
    return;
  }
  collection.authRule = "verified = true && (isBanned != true || bannedUntil < @now)";
  const emailF = collection.fields.getByName("email");
  if (emailF) emailF.required = true;
  const pa = collection.passwordAuth;
  if (pa) pa.identityFields = ["email"];
  app.save(collection);
});