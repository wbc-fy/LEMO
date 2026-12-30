// 与投诉事务共用唯一的生效限制。Web 只需型号 ID，不能读取投诉人、案号或证据。
// 目录分页已经过 PB 的 listRule、过滤和排序。只为匿名索引的两种固定投影批量处理，
// 避免每千行启动上千次 JS enrich。展开关系、详情和其他字段仍走默认流程。
onRecordsListRequest((e) => {
  const query = e.requestEvent.request.url.query();
  const fields = query.get("fields");
  const full = "id,updated,name,brand,grade,scale,productType,productNo,priceJpy,machineCode,version,englishName,aliases,jan,janUrl,releaseDate,intro,sourceUrl,extraBarcodes,photo,photoCredit,collectionId,collectionName";
  if (e.requestEvent.auth || query.get("expand") || query.get("sort") !== "id" ||
      (fields !== "id,updated" && fields !== full)) return e.next();

  if (fields === full) {
    const ids = arrayOf(new DynamicModel({ target: "" }));
    e.app.db().newQuery("SELECT target FROM lemo_claims WHERE kind='kits' AND hold!=''").all(ids);
    const held = new Set(ids.map(row => row.target));
    for (const record of e.records) if (held.has(record.id)) record.hide("photo");
  }
  // 沿用 RequestEvent 的 fields 裁剪及 Record 的公开序列化，不返回数据库原始列。
  e.result.items = e.records;
  return e.requestEvent.json(200, e.result);
}, "kits");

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
