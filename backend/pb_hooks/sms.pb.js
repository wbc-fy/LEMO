/// <reference path="../pb_data/types.d.ts" />
routerAdd("GET", "/api/lemo/sms/status", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, { enabled: $os.getenv("LEMO_SMS_ENABLED") === "1",
    bound: require(__hooks + "/_phoneGate.js").bound(e.auth) });
});
routerAdd("POST", "/api/lemo/sms/phone-send", e => {
  return require(__hooks + "/_sms.js").phoneSend(e);
}, $apis.bodyLimit(4096));
routerAdd("POST", "/api/lemo/sms/phone-auth", e => {
  e.response.header().set("Cache-Control", "private, no-store");
  return require(__hooks + "/_sms.js").phoneAuth(e);
}, $apis.bodyLimit(4096));
routerAdd("POST", "/api/lemo/sms/send", (e) => {
  return require(__hooks + "/_sms.js").send(e);
}, $apis.bodyLimit(4096));
routerAdd("POST", "/api/lemo/sms/bind", (e) => {
  if (e.auth.getString("smsReceipt")) throw new BadRequestError("此账号已绑定手机号");
  return require(__hooks + "/_sms.js").bind(e);
}, $apis.requireAuth("users"), $apis.bodyLimit(4096));
routerAdd("POST", "/api/lemo/sms/request-reset", e => {
  return require(__hooks + "/_sms.js").requestReset(e);
}, $apis.bodyLimit(4096));
routerAdd("POST", "/api/lemo/sms/reset", e => {
  return require(__hooks + "/_sms.js").reset(e);
}, $apis.bodyLimit(4096));
