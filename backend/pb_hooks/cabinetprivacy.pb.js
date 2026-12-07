/// <reference path="../pb_data/types.d.ts" />

// 字段在 schema 层默认隐藏，API 和实时响应仅向本人恢复序列化。
onRecordEnrich((e) => {
  try {
    const auth = e.requestInfo?.auth;
    if (auth && (auth.isSuperuser() ||
      (auth.collection().name === "users" && auth.id === e.record.getString("ownerId")))) {
      e.record.unhide("price", "note", "buildLog");
    }
  } finally {
    e.next();
  }
}, "owned_models");

// PocketBase 的默认表单忽略隐藏字段。仅接回本人创建请求中的值；归属由服务端钉死。
onRecordCreateRequest((e) => {
  /* R-11：媒体配额（字节 + 文件数），失败关闭。 */
  try {
    const quota = require(__hooks + "/_mediaquota.js");
    if (e.auth && !e.auth.isSuperuser()) quota.assertQuota(e, e.record.getString("ownerId"));
  } catch (err) {
    if (err && err.status === 429) throw err;
    console.log("[mediaquota] owned_models create 检查异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验媒体配额，请稍后重试");
  }
  const auth = e.auth;
  if (auth && !auth.isSuperuser() && auth.collection().name === "users") {
    /* R-04：owned_models.createRule 已收紧；这里再覆盖一次 ownerId，防规则漂移/
       未来后台放宽。封禁期用户不允许新建展柜内容。 */
    e.record.set("ownerId", auth.id);
    let banned = false;
    try {
      if (auth.getBool("isBanned")) {
        const until = auth.getString("bannedUntil") || "";
        const now = new Date().toISOString().slice(0, 19).replace("T", " ");
        banned = !until || until >= now;
      }
    } catch (err) {
      console.log("[security] 封禁判定异常，拒绝: " + err);
      throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
    }
    if (banned) throw new BadRequestError("账号已被封禁", null);
    const body = new DynamicModel({ price: nullFloat(), note: nullString(), buildLog: nullArray() });
    e.bindBody(body);
    for (const name of ["price", "note", "buildLog"]) e.record.set(name, body[name]);
  }
  e.next();
}, "owned_models");
