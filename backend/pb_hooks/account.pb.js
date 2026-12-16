/// <reference path="../pb_data/types.d.ts" />

// 注销仅作用于当前身份。程序化删除不经过 Request 钩子，在事务中重新检查权限和密码。
routerAdd("POST", "/api/lemo/account/close", (e) => {
  const body = e.requestInfo().body || {};
  if (body.confirm !== "注销账号" || body.accountId !== e.auth.id ||
      typeof body.password !== "string" || !body.password || body.password.length > 256) {
    throw new BadRequestError("请核对账号与注销确认信息");
  }
  e.app.runInTransaction((tx) => {
    const me = tx.findRecordById("users", e.auth.id);
    if (me.getBool("isBanned") || me.getBool("isAdmin") ||
        me.getString("email").toLowerCase() === "demo@lemo.local") {
      throw new ForbiddenError("该账号无法自行注销");
    }
    if (!me.validatePassword(body.password)) throw new BadRequestError("当前密码不正确");
    tx.delete(me);
  });
  return e.json(200, { closed: true });
}, $apis.requireAuth("users"));
