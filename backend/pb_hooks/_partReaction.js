// 点赞与收藏共用归属和可见性检查，手机号及互动限制由各自的请求钩子决定。
function check(e, action) {
  if (!e.auth || e.auth.isSuperuser()) return;
  e.record.set("ownerId", e.auth.id);
  const rows = e.app.findRecordsByFilter("mod_parts", "id={:p} && status='published'", "", 1, 0,
    { p: e.record.getString("partId") });
  if (!rows.length) throw new BadRequestError("这件作品已不可" + action);
}
module.exports = { check };
