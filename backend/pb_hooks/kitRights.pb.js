// 与投诉事务共用唯一的生效限制。Web 只需型号 ID，不能读取投诉人、案号或证据。
routerAdd("GET", "/api/lemo/kit-image-holds", (e) => {
  const ids = arrayOf(new DynamicModel({ target: "" }));
  e.app.db().newQuery("SELECT target FROM lemo_claims WHERE kind='kits' AND hold!=''").all(ids);
  e.response.header().set("Cache-Control", "no-store");
  return e.json(200, ids.map(row => row.target));
});

onRecordEnrich((e) => {
  try {
    if (e.record.getStringSlice("photo").length &&
        require(__hooks + "/_copyright.js").kitHeld(e.app, e.record.id)) e.record.hide("photo");
  } finally {
    e.next();
  }
}, "kits");

onFileDownloadRequest((e) => {
  if (!e.record || require(__hooks + "/_copyright.js").kitHeld(e.app, e.record.id))
    throw new NotFoundError();
  e.next();
}, "kits");
