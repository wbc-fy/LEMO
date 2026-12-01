/// <reference path="../pb_data/types.d.ts" />
// 用同一条 SQL 写入服务端 UTC 游标，多个设备同时操作也不会回退。
routerAdd("POST", "/api/lemo/notifications/read", (e) => {
  if (!e.auth || e.auth.collection().name !== "users") {
    return e.json(401, { ok: false, error: "请先登录" });
  }
  const now = new Date().toISOString().replace("T", " ");
  e.app.db().newQuery(`INSERT INTO user_prefs(id,ownerId,notifReadAt,created,updated)
    VALUES(substr(lower(hex(randomblob(8))),1,15),{:owner},{:now},{:now},{:now})
    ON CONFLICT(ownerId) DO UPDATE SET notifReadAt=max(user_prefs.notifReadAt,excluded.notifReadAt),
      updated=excluded.updated`).bind({ owner: e.auth.id, now }).execute();
  return e.json(200, { ok: true });
});
