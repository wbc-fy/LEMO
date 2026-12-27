/// <reference path="../pb_data/types.d.ts" />
// 账号端只接受当前用户的国内凭据，机器端只接受服务间密钥。
routerAdd("POST", "/api/lemo/international/account", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, require(__hooks + "/_international.js").account(e));
}, $apis.requireAuth("users"), $apis.bodyLimit(2048));

routerAdd("POST", "/api/lemo/international/exchange", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, require(__hooks + "/_international.js").verify(e, true));
}, $apis.bodyLimit(2048));

routerAdd("POST", "/api/lemo/international/check", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, require(__hooks + "/_international.js").verify(e, false));
}, $apis.bodyLimit(2048));

cronAdd("lemo_community_expire", "17 * * * *", () => {
  $app.db().newQuery("DELETE FROM lemo_community_tickets WHERE expires<={:now}").bind({ now: Date.now() }).execute();
});
