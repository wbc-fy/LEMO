/// <reference path="../pb_data/types.d.ts" />
/**
 * B6 审查修（P1）：店铺 updateRule 向店主开放整行 → 店主可把运营停用的店改回展示。
 * PB 规则层做不到字段级限制，故钩子收权：
 *   - 非超管非管理员：status 与 ownerId 一律不可改（恢复展示/转移归属=运营职能）；
 *     店铺资料（url/label/platform）仍可自维；
 *   - 非超管非管理员创建：status 强制 active（防申请态/停用态自造）。
 * 拒绝分支 throw 不 next（§八.20 例外）；放行恒 e.next()；判定内联 handler 体内（§八.8）。
 */
onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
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
      let isAdmin = false;
      try {
        isAdmin = e.app.findRecordById("users", e.auth.id).getBool("isAdmin");
      } catch (err) {
        isAdmin = false;
      }
      if (!isAdmin) {
        const original = e.record.original();
        if (e.record.getString("status") !== original.getString("status")) {
          throw new BadRequestError("店铺展示状态由运营调整，店主可改店铺资料");
        }
        if (e.record.getString("ownerId") !== original.getString("ownerId")) {
          throw new BadRequestError("店铺归属不可变更");
        }
      }
    }
    e.next();
  },
  "shops"
);

onRecordCreateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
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
      let isAdmin = false;
      try {
        isAdmin = e.app.findRecordById("users", e.auth.id).getBool("isAdmin");
      } catch (err) {
        isAdmin = false;
      }
      if (!isAdmin) e.record.set("status", "active");
    }
    e.next();
  },
  "shops"
);