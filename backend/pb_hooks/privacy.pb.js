/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  "POST",
  "/api/lemo/privacy",
  (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    return e.json(200, require(__hooks + "/_privacy.js").handle(e, false));
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(8192),
);

routerAdd(
  "POST",
  "/api/lemo/privacy/review",
  (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    return e.json(200, require(__hooks + "/_privacy.js").handle(e, true));
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(8192),
);

cronAdd("lemo_privacy_cleanup", "31 3 * * *", () => {
  require(__hooks + "/_privacy.js").cleanup($app, Date.now());
});
