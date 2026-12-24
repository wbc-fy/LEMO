/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  "POST",
  "/api/lemo/youth",
  (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    return e.json(200, require(__hooks + "/_youth.js").handle(e));
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(4096),
);
cronAdd("lemo_youth_cleanup", "43 3 * * *", () => {
  require(__hooks + "/_youth.js").cleanup($app, Date.now());
});
