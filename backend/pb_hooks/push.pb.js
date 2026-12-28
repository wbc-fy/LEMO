/// <reference path="../pb_data/types.d.ts" />
routerAdd("POST", "/api/lemo/push/device", e => {
  const body = e.requestInfo().body || {};
  const endpoint = body.endpoint;
  if (typeof endpoint !== "string" || endpoint.length > 2048 ||
    !/^fcm:[A-Za-z0-9_:-]{40,1800}$/.test(endpoint) && !/^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm|wp)\/send|updates\.push\.services\.mozilla\.com\/wpush\/v[12]|web\.push\.apple\.com)\/[a-zA-Z0-9_.:=-]+$/.test(endpoint))
    throw new BadRequestError("暂不支持此推送服务");
  const owner = e.auth.id;
  const youth = require(__hooks + "/_youth.js");
  const domestic = require(__hooks + "/_edition.js").domestic();
  if (body.status === true) {
    if (youth.minor(e.auth)) return e.json(200, { inbox: false, activity: false });
    const device = e.app.findRecordsByFilter("push_devices",
      "owner={:owner} && endpoint={:endpoint} && expires>{:now}", "", 1, 0, { owner, endpoint, now: Date.now() })[0];
    return e.json(200, { inbox: !domestic && !!device && device.getBool("inbox"), activity: !!device && device.getBool("activity") });
  }
  if (body.remove === true) {
    e.app.db().newQuery("DELETE FROM push_devices WHERE owner={:owner} AND endpoint={:endpoint}").bind({ owner, endpoint }).execute();
    return e.json(200, { enabled: false });
  }
  if (String($os.getenv("LEMO_PUSH_SECRET") || "").length < 32) throw new ApiError(503, "推送服务尚未启用");
  if (domestic && body.inbox === true && body.activity !== true) throw new ForbiddenError("国内版未开放私信提醒");
  if (body.inbox !== true && body.activity !== true) throw new BadRequestError("请选择提醒类型");
  require(__hooks + "/_ratecounters.js").enforce(e, [{
    bucket: "push:user:" + owner, windowSeconds: 3600, limitEnv: "LEMO_LIMIT_PUSH_PER_HOUR",
    fallback: 30, message: "设置过于频繁，请稍后再试",
  }]);
  e.app.runInTransaction(tx => {
    if (youth.minor(tx.findRecordById("users", owner))) throw new ForbiddenError("未成年人模式下不提供推送");
    // 令牌轮换与重新绑定在同一事务，五台已满时也能换新。
    if (typeof body.previous === "string" && body.previous !== endpoint &&
        /^fcm:[A-Za-z0-9_:-]{40,1800}$/.test(body.previous) && endpoint.startsWith("fcm:"))
      tx.db().newQuery("DELETE FROM push_devices WHERE owner={:owner} AND endpoint={:endpoint}")
        .bind({ owner, endpoint: body.previous }).execute();
    const found = tx.findRecordsByFilter("push_devices", "endpoint={:ep}", "", 1, 0, { ep: endpoint });
    if (found.length && found[0].getString("owner") !== owner) throw new BadRequestError("请重新订阅此设备");
    if (!found.length && tx.findRecordsByFilter("push_devices", "owner={:uid} && expires>{:now}", "", 5, 0,
      { uid: owner, now: Date.now() }).length >= 5) throw new BadRequestError("已达到五台设备上限");
    const row = found[0] || new Record(tx.findCollectionByNameOrId("push_devices"));
    row.set("owner", owner);
    row.set("endpoint", endpoint);
    row.set("inbox", !domestic && body.inbox === true);
    row.set("activity", body.activity === true);
    row.set("expires", Date.now() + 90 * 86400000);
    row.set("queued", 0);
    row.set("revision", $security.randomString(18));
    row.set("attempts", 0);
    row.set("afterTime", 0);
    tx.save(row);
  });
  return e.json(200, { enabled: true });
}, $apis.requireAuth("users"));

// 只在成功落库后发信号。投递失败不阻塞消息写入和实时广播。
onRecordAfterCreateSuccess(e => {
  try { require(__hooks + "/_push.js").queue(e); }
  catch (_) { console.log("[push] 提醒入队失败"); }
  finally { e.next(); }
}, "private_messages", "notifications");

onRecordAfterUpdateSuccess(e => {
  try {
    if (e.record.getString("time") !== e.record.original().getString("time")) require(__hooks + "/_push.js").queue(e);
  } catch (_) { console.log("[push] 聚合提醒入队失败"); }
  finally { e.next(); }
}, "notifications");

cronAdd("lemo_push_dispatch", "* * * * *", () => {
  try { require(__hooks + "/_push.js").dispatch($app); }
  catch (_) { console.log("[push] 提醒任务失败"); }
});
