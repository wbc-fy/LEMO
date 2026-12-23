/// <reference path="../pb_data/types.d.ts" />
/**
 * shops 写路径服务端守卫。
 *
 * B6 审查修（P1）：店铺 updateRule 向店主开放整行 → 店主可把运营停用的店改回展示。
 * PB 规则层做不到字段级限制，故钩子收权：
 *   - 非超管非管理员：status 与 ownerId 一律不可改（恢复展示/转移归属=运营职能）；
 *     店铺资料（url/label/platform）仍可自维；
 *   - 非超管非管理员创建：status 强制 active（防申请态/停用态自造）。
 * 拒绝分支 throw 不 next（§八.20 例外）；放行恒 e.next()；判定内联 handler 体内（§八.8）。
 *
 * R-14（2026-12-07 复核）：店铺 url 是**店主可自维、最终直接进 `<a href>`** 的外链，
 *   此前只有前端无协议校验（实测无任何 URL 归一化），`javascript:`/`data:` 直写即
 *   点开执行、`http:`/userinfo 可钓鱼。本钩子补服务端协议白名单：
 *   - 必须 https:// 开头、host 非空、无 userinfo、无空白/反斜杠，端口纯数字；
 *   - **只在 url 被改动时校验**（create 恒校验）——存量脏链不阻塞运营停用/治理，
 *     否则一条历史 `javascript:` 行连「停用」都点不动（门关不上的最小授权反例）；
 *   - JSVM 里**没有 WHATWG `URL` 全局**（2026-12-07 临时实例探针实测
 *     `new URL(...)` → ReferenceError: URL is not defined，本机 Node 有该全局，
 *     单测环境与真 PB 的差异就在这里），故手工解析 authority，别照浏览器口径写。
 *   - 改链即回「待复核」：`needsReview` 布尔列（迁移 1798800000）只由服务端写——
 *     非管理员改链 → true（客户端自带 false 无效，防自核准）；管理员/超管改链 →
 *     false（运营改链=已复核）；不改链的普通编辑不碰复核位（不误伤）。
 *     消费端（ProfileTabs / ModPartShops）对 needsReview 行不渲染可点击外链。
 */

onRecordUpdateRequest(
  (e) => {
    const record = e.record;
    const original = record.original();
    /* R-14：只对「url 真被改动」的请求做协议校验与复核位流转。trim 后比较，
       纯空白改动既不算改链、也不误标复核。 */
    const urlNow = (record.getString("url") || "").trim();
    const urlPrev = (original.getString("url") || "").trim();
    const urlChanged = urlNow !== urlPrev;
    if (urlChanged) {
      const schemeOk = /^https:\/\//i.test(urlNow);
      let hostOk = false;
      if (schemeOk) {
        const rest = urlNow.slice(8);
        const cut = rest.search(/[\/?#]/);
        const authority = cut === -1 ? rest : rest.slice(0, cut);
        /* 只接受 host[:port]：排除 userinfo(@)、空 host、空白、反斜杠（浏览器会把
           \ 当 /，`https://evil.com\@good` 类混淆）、以及多冒号（IPv6 不开放） */
        hostOk = /^[^\/?#@\\\s]+$/.test(authority);
        if (hostOk) {
          const colon = authority.lastIndexOf(":");
          const host = colon === -1 ? authority : authority.slice(0, colon);
          const port = colon === -1 ? "" : authority.slice(colon + 1);
          hostOk =
            host.length > 0 &&
            (port === "" || /^[0-9]{1,5}$/.test(port)) &&
            (colon === -1 || authority.indexOf(":") === colon);
        }
      }
      if (!schemeOk || !hostOk) {
        throw new BadRequestError("店铺链接必须是以 https:// 开头的完整网址", null);
      }
      record.set("url", urlNow);
    }
    let admin = false;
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
      try {
        admin = e.app.findRecordById("users", e.auth.id).getBool("isAdmin");
      } catch (err) {
        admin = false;
      }
      if (!admin) {
        if (record.getString("status") !== original.getString("status")) {
          throw new BadRequestError("店铺展示状态由运营调整，店主可改店铺资料");
        }
        if (record.getString("ownerId") !== original.getString("ownerId")) {
          throw new BadRequestError("店铺归属不可变更");
        }
      }
    } else if (e.auth) {
      admin = true; // 超管=运营，与 isAdmin 同权
    }
    /* R-14 复核位：非管理员改链 → 待复核（且不能自行清除）；管理员/超管改链 → 已复核 */
    if (!admin) {
      record.set("needsReview", urlChanged ? true : original.getBool("needsReview"));
    } else if (urlChanged) {
      record.set("needsReview", false);
    }
    require(__hooks + "/_patrol.js").review(e.app,e.record,"shops",true);
    e.next();
  },
  "shops"
);

onRecordCreateRequest(
  (e) => {
    /* R-14：create 恒校验 url（不区分角色——脏链不该再新入库） */
    const record = e.record;
    const urlNow = (record.getString("url") || "").trim();
    const schemeOk = /^https:\/\//i.test(urlNow);
    let hostOk = false;
    if (schemeOk) {
      const rest = urlNow.slice(8);
      const cut = rest.search(/[\/?#]/);
      const authority = cut === -1 ? rest : rest.slice(0, cut);
      hostOk = /^[^\/?#@\\\s]+$/.test(authority);
      if (hostOk) {
        const colon = authority.lastIndexOf(":");
        const host = colon === -1 ? authority : authority.slice(0, colon);
        const port = colon === -1 ? "" : authority.slice(colon + 1);
        hostOk =
          host.length > 0 &&
          (port === "" || /^[0-9]{1,5}$/.test(port)) &&
          (colon === -1 || authority.indexOf(":") === colon);
      }
    }
    if (!schemeOk || !hostOk) {
      throw new BadRequestError("店铺链接必须是以 https:// 开头的完整网址", null);
    }
    record.set("url", urlNow);
    let admin = false;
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
      try {
        admin = e.app.findRecordById("users", e.auth.id).getBool("isAdmin");
      } catch (err) {
        admin = false;
      }
      if (!admin) record.set("status", "active");
    } else if (e.auth) {
      admin = true;
    }
    /* 非管理员新建=未复核外链（消费端先不渲染可点击链接）；运营直建视为已复核 */
    record.set("needsReview", !admin);
    require(__hooks + "/_patrol.js").review(e.app,e.record,"shops",false);
    e.next();
  },
  "shops"
);

/**
 * /me/shops 自删（迁移 1800011900 放开 deleteRule）：
 * 规则已把删除限定在本人行，钩子只补「封禁账号不可写」这一条一致性约束——
 * 与 create/update 同口径（非超管先判封禁，管理员也被挡；superuser 豁免）。
 * 放行恒 e.next()；拒绝分支 throw 不 next（Request 链无广播义务，§八.20）。
 */
onRecordDeleteRequest(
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
    }
    e.next();
  },
  "shops"
);
