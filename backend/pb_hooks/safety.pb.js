/// <reference path="../pb_data/types.d.ts" />
// 沿用 #304 的匿名回执，查询和复核均不把回执放在 URL 中。
routerAdd(
  "POST",
  "/api/lemo/safety",
  (e) => {
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, require(__hooks + "/_safety.js").submit(e));
  },
  $apis.bodyLimit(8192),
);

routerAdd(
  "POST",
  "/api/lemo/safety/review",
  (e) => {
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, require(__hooks + "/_safety.js").review(e));
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(8192),
);

onRecordEnrich((e) => {
  const auth = e.requestInfo?.auth;
  if (!auth || !(auth.isSuperuser() || auth.getBool("isAdmin"))) e.record.hide("handlerId");
  e.next();
}, "reports");

routerAdd("GET", "/api/lemo/profile-region/{id}", e => require(__hooks + "/_ipRegion.js").current(e));

cronAdd("lemo_safety_cleanup", "19 3 * * *", () => {
  require(__hooks + "/_safety.js").cleanup($app, Date.now());
  $app.db().newQuery("DELETE FROM lemo_profile_regions WHERE at <= {:before}")
    .bind({ before: Date.now() - 90 * 86400000 }).execute();
});
