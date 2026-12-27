routerAdd(
  "POST",
  "/api/lemo/copyright",
  (e) => {
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, require(__hooks + "/_copyright.js").handle(e));
  },
  $apis.bodyLimit(16000),
);
