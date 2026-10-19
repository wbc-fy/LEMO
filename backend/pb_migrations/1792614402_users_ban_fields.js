/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次7③：users 加封禁字段 + authRule 扩展（管理员可封禁任何用户，选时长，到期自动解封）。
 *
 * 为什么不用 PB 原生封禁：types.d.ts 全文无 bannedUntil/ban/unban（JSVM 未暴露），
 *   且原生 ban 端点要求超管权限——管理员（非超管 token）用不了。故自建两字段：
 *   - isBanned (bool)：封禁开关（authRule 布尔判定明确，规避日期空值歧义）
 *   - bannedUntil (date)：解封时刻（管理员按时长写入 now+1天/7天/30天，永久=远未来哨兵）
 *
 * authRule 机制（1792528007 查证：authRule 在密码校验通过后、发 token 前生效，
 *   不满足 → 403）：从 `verified = true` 扩展为
 *     `verified = true && (isBanned != true || bannedUntil < @now)`
 *   真值表（零 NULL 风险设计）：
 *     - 未封禁（isBanned 空/false）：`isBanned != true` → TRUE 短路，**不碰日期**（避开空日期比较歧义）→ 放行
 *     - 封禁生效中（bannedUntil 未来）：`isBanned != true`=FALSE，`bannedUntil < @now`=FALSE（未来）→ 拦截（登录/刷新均 403）
 *     - 封禁已过期（bannedUntil 过去）：`isBanned != true`=FALSE，`bannedUntil < @now`=TRUE（过去，且此时 bannedUntil 必非空）→ **登录即自动解封**，无需 cron
 *
 * ⚠️ authRule 是高危项：写错会锁死全站登录。REST 探针必须先验证
 *   「已验证未封禁用户仍能登录」+「封禁用户登录 403」+「过期封禁自动放行」再定型。
 *   若日期规则语法 `bannedUntil < @now` 不被接受 → 回退纯 bool `verified = true && isBanned != true`
 *   （到期解封改由管理员手动/cron 清 isBanned，牺牲自动过期）。
 *
 * 权限：isBanned/bannedUntil 仅超管或管理员可改（users updateRule/manageRule 放宽见
 *   1792614401；guard.pb.js 拦普通用户自我解封，同 official/verified 保护）。
 * DateField/BoolField 构造器 types.d.ts:521/查证存在。幂等范式照 1792343519。
 * down：还原 authRule=`verified = true`（非 ""，保留邮箱验证门槛）+ removeByName 两字段。
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  let hasBanned = true;
  try { hasBanned = Boolean(users.fields.getByName("isBanned")); } catch (e) { hasBanned = false; }
  if (!hasBanned) users.fields.add(new BoolField({ name: "isBanned" }));

  let hasUntil = true;
  try { hasUntil = Boolean(users.fields.getByName("bannedUntil")); } catch (e) { hasUntil = false; }
  if (!hasUntil) users.fields.add(new DateField({ name: "bannedUntil" }));

  users.authRule = "verified = true && (isBanned != true || bannedUntil < @now)";

  return app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.authRule = "verified = true";
  try { users.fields.removeByName("isBanned"); } catch (e) { /* 已不存在 */ }
  try { users.fields.removeByName("bannedUntil"); } catch (e) { /* 已不存在 */ }
  return app.save(users);
});
