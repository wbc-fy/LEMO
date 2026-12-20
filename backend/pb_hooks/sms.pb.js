/// <reference path="../pb_data/types.d.ts" />
routerAdd("GET", "/api/lemo/sms/status", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, { enabled: $os.getenv("LEMO_SMS_ENABLED") === "1",
    bound: !!(e.auth && e.auth.collection().name === "users" && e.auth.getString("smsReceipt")) });
});
routerAdd("POST", "/api/lemo/sms/send", (e) => {
  return require(__hooks + "/_sms.js").send(e);
}, $apis.bodyLimit(4096));
routerAdd("POST", "/api/lemo/sms/bind", (e) => {
  if (e.auth.getString("smsReceipt")) throw new BadRequestError("此账号已绑定手机号");
  const receipt = require(__hooks + "/_sms.js").check(e, "bind:" + e.auth.id);
  const saved = e.app.db().newQuery("UPDATE users SET smsReceipt={:receipt} WHERE id={:id} AND smsReceipt=''")
    .bind({ receipt, id: e.auth.id }).execute();
  if (saved.rowsAffected() !== 1) throw new BadRequestError("请刷新账号状态");
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"), $apis.bodyLimit(4096));
