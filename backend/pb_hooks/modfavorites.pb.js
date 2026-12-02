/// <reference path="../pb_data/types.d.ts" />
/**
 * 改件收藏的服务端闸门（2026-12-03，与迁移 1797200000 配套）。
 *
 * - ownerId 一律以登录身份覆盖：客户端传什么都不能替别人收藏（字段级写权限之外
 *   的第二道保险，同 comments 的 authorId 口径）。
 * - 只有 published 作品可收藏：作品下架/删除后，前端还能从旧页面点一次，
 *   这里挡在写入口，避免收藏表里堆积指向不存在作品的死行。
 * - 超管 / 后台任务不受 ownerId 覆盖（保持一致，便于排查与清理）。
 *
 * 铁律：本钩子是「Request 链拒绝」分支的一种——拒绝时 throw 不 e.next()；
 * 放行时由 e.next() 继续核心写入与实时广播。
 */
onRecordCreateRequest((e) => {
  if (e.auth && !e.auth.isSuperuser()) {
    e.record.set("ownerId", e.auth.id);
    const partId = e.record.getString("partId");
    const available = e.app.findRecordsByFilter(
      "mod_parts",
      "id={:p} && status='published'",
      "",
      1,
      0,
      { p: partId }
    );
    if (!available.length) throw new BadRequestError("这件作品已不可收藏");
  }
  e.next();
}, "mod_part_favorites");

/**
 * 计数维护（与迁移 1797400000 配套）：收藏行落库/删除后原子增减 mod_parts.favoriteCount。
 */
onRecordAfterCreateSuccess((e) => {
  const partId = e.record.getString("partId");
  if (partId) {
    try {
      e.app
        .db()
        .newQuery("UPDATE mod_parts SET favoriteCount = COALESCE(favoriteCount, 0) + 1 WHERE id = {:p}")
        .bind({ p: partId })
        .execute();
    } catch (err) { /* 计数失败不影响收藏 */ }
  }
  e.next();
}, "mod_part_favorites");

onRecordAfterDeleteSuccess((e) => {
  const partId = e.record.getString("partId");
  if (partId) {
    try {
      e.app
        .db()
        .newQuery("UPDATE mod_parts SET favoriteCount = MAX(COALESCE(favoriteCount, 0) - 1, 0) WHERE id = {:p}")
        .bind({ p: partId })
        .execute();
    } catch (err) { /* 计数失败不影响取消收藏 */ }
  }
  e.next();
}, "mod_part_favorites");
