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
  require(__hooks + "/_phoneGate.js").check(e.auth);
  require(__hooks + "/_patrol.js").guard(e.app, "reaction");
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

// 计数由 1797500000 迁移的数据库触发器在同一写事务维护。
