/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 安全债收口（TODO §2）：users 公开面泄漏特权字段 → hidden=true。
 *   匿名 list/view 刻意放开（官方主页按 handle 查人 + overlayAuthors 依赖），
 *   但返回体含 isAdmin/isBanned/bannedUntil/verified → 可枚举管理员/封禁态。
 *   PB 0.40 字段无 hiddenRule（types.d.ts 实测只有 hidden）→ 一律 hidden，
 *   本人/管理员读改走 pb_hooks 只读通道（self-flags / user-flags，同批）。
 *   email 本就 emailVisibility=false 不受影响；official 认证徽章保持公开。
 *   幂等：已 hidden 即跳过。down 还原 hidden=false。
 */
migrate((app) => {
  const NAMES = ["isAdmin", "isBanned", "bannedUntil", "verified"];
  let collection;
  try {
    collection = app.findCollectionByNameOrId("users");
  } catch (e) {
    return;
  }
  let changed = false;
  for (const n of NAMES) {
    const f = collection.fields.getByName(n);
    if (f && !f.hidden) {
      f.hidden = true;
      changed = true;
    }
  }
  if (changed) app.save(collection);
}, (app) => {
  const NAMES = ["isAdmin", "isBanned", "bannedUntil", "verified"];
  let collection;
  try {
    collection = app.findCollectionByNameOrId("users");
  } catch (e) {
    return;
  }
  for (const n of NAMES) {
    const f = collection.fields.getByName(n);
    if (f) f.hidden = false;
  }
  app.save(collection);
});