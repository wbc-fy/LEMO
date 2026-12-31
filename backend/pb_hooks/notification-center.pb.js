/// <reference path="../pb_data/types.d.ts" />

/** 只推进本人的游标。用户刷新后才看见的新通知继续保留未读状态。 */
routerAdd("POST", "/api/lemo/notifications/read", (e) => {
  const through = (e.requestInfo().body || {}).through;
  if (typeof through !== "string" || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}Z$/.test(through)) {
    return e.json(400, { error: "通知阅读位置无效" });
  }
  const ownerId = e.auth.id;
  const filter = "ownerId={:ownerId} && created<={:through}" +
    (require(__hooks + "/_edition.js").toolsOnly() ? " && kind='system'" : "");
  let readAt = "";
  e.app.runInTransaction((tx) => {
    const prefs = tx.findRecordsByFilter("user_prefs", "ownerId={:ownerId}", "", 1, 0, { ownerId });
    const latest = tx.findRecordsByFilter(
      "notifications", filter, "-created,-id", 1, 0, { ownerId, through },
    );
    readAt = prefs[0]?.getString("notifReadAt") || "";
    const bound = latest[0]?.getString("created");
    if (!bound || bound <= readAt) return;
    const pref = prefs[0] || new Record(tx.findCollectionByNameOrId("user_prefs"), { ownerId });
    pref.set("notifReadAt", bound);
    tx.save(pref);
    readAt = bound;
  });
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, { readAt });
}, $apis.requireAuth("users"));
