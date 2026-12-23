/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  "POST",
  "/api/lemo/patrol",
  (e) => {
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, require(__hooks + "/_patrol.js").manage(e));
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(8192),
);

onFileDownloadRequest(
  (e) => {
    const r = e.record;
    if (r && r.getString("status") !== "published") {
      e.requestEvent.response.header().set("Cache-Control", "private, no-store");
      if (
        !e.auth ||
        !(e.auth.isSuperuser() || e.auth.getBool("isAdmin") || e.auth.id === r.getString("authorId"))
      )
        throw new NotFoundError();
    }
    e.next();
  },
  "posts",
  "mod_parts",
);
cronAdd("lemo_patrol_retention", "41 3 * * *", () => {
  $app
    .db()
    .newQuery("DELETE FROM lemo_patrol_log WHERE at < {:cut}")
    .bind({ cut: Date.now() - 200 * 86400000 })
    .execute();
});
