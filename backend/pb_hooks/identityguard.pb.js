/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-04：历史展柜/收藏集/构建进度集合的创建归属与封禁守卫。
 *
 * 这些集合的 createRule 已收紧为 ownerId=@request.auth.id；本文件再在请求层
 * 强制覆盖 ownerId，并把 collection_sets.ownerHandle 从当前用户实时派生，
 * 防止客户端自带别人的 handle 让收藏集出现在他人主页。
 *
 * 事件占用（铁律②按 (事件, 集合tag) 判）：
 *   - virtual_collectibles / collection_sets / build_sessions 的 Create Request
 *     此前全仓无注册（cabinetprivacy 只占 owned_models create；cabinetrev 只占 update），
 *     本文件是唯一注册方。
 *   - 放行分支恒 e.next()；拒绝分支 throw 不 next（§八.20 例外）。
 *
 * 改本文件必须重启 PocketBase serve 才生效。
 */

onRecordCreateRequest((e) => {
  if (!e.auth || e.auth.isSuperuser()) {
    e.next(); // 超管/种子导入照旧；匿名由规则拒绝
    return;
  }
  let cname = "";
  try {
    cname = typeof e.auth.collection === "function"
      ? e.auth.collection().name
      : String(e.auth.collection || "");
  } catch (err) { cname = ""; }
  if (cname && cname !== "users") {
    e.next(); // 非 users 身份（如 worker）由规则/集合权限拒绝
    return;
  }
  const rec = e.record;
  if (!rec) throw new ApiError(503, "暂时无法校验归属，请稍后重试");
  const col = e.collection ? String(e.collection.name) : "";
  try {
    rec.set("ownerId", e.auth.id);
    if (col === "collection_sets") rec.set("ownerHandle", e.auth.getString("handle") || "");
  } catch (err) {
    console.log("[identityguard] 归属覆盖失败，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验归属，请稍后重试");
  }
  let banned = false;
  try {
    if (e.auth.getBool("isBanned")) {
      const until = e.auth.getString("bannedUntil") || "";
      const now = new Date().toISOString().slice(0, 19).replace("T", " ");
      banned = !until || until >= now;
    }
  } catch (err) {
    console.log("[security] 封禁判定异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
  }
  if (banned) throw new BadRequestError("账号已被封禁", null);
  if (e.collection.name === "collection_sets" && e.record.getBool("isPublic")) {
    require(__hooks + "/_phoneGate.js").check(e.auth);
  }
  if (col !== "build_sessions") require(__hooks + "/_patrol.js").review(e.app, rec, col, false);
  e.next();
}, "virtual_collectibles", "collection_sets", "build_sessions");
