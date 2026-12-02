/// <reference path="../pb_data/types.d.ts" />
/**
 * 改件点赞的服务端闸门（与迁移 1797300000 配套）。
 *
 * - ownerId 一律按登录身份覆盖（同收藏口径，客户端不能替别人点赞）。
 * - 只有 published 作品可点赞：下架/删除后旧页面残留的点击不落库。
 * - 放行分支必须 e.next() 续链（否则核心写入与实时广播被截断）；
 *   拒绝分支 throw 不 next（Request 链拒绝无广播义务）。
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
    if (!available.length) throw new BadRequestError("这件作品已不可点赞");
  }
  e.next();
}, "mod_part_likes");

/**
 * 计数维护（与迁移 1797400000 配套）：点赞行落库/删除后原子增减 mod_parts.likeCount。
 * After*Success 只在行确实写入/删除后触发；计数器失败不回滚业务行（点赞本身是事实）。
 */
onRecordAfterCreateSuccess((e) => {
  const partId = e.record.getString("partId");
  if (partId) {
    try {
      e.app
        .db()
        .newQuery("UPDATE mod_parts SET likeCount = COALESCE(likeCount, 0) + 1 WHERE id = {:p}")
        .bind({ p: partId })
        .execute();
    } catch (err) { /* 计数失败不影响点赞 */ }
  }
  e.next();
}, "mod_part_likes");

onRecordAfterDeleteSuccess((e) => {
  const partId = e.record.getString("partId");
  if (partId) {
    try {
      e.app
        .db()
        .newQuery("UPDATE mod_parts SET likeCount = MAX(COALESCE(likeCount, 0) - 1, 0) WHERE id = {:p}")
        .bind({ p: partId })
        .execute();
    } catch (err) { /* 计数失败不影响取消点赞 */ }
  }
  e.next();
}, "mod_part_likes");
