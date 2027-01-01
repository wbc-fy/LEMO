// 端点和原文都不得写进日志。每分钟合并同设备提醒，以版本号保护发送途中到达的新消息。
function queue(e) {
  if (String($os.getenv("LEMO_PUSH_SECRET") || "").length < 32) return;
  const inbox = e.record.collection().name === "private_messages";
  const domestic = require(__hooks + "/_edition.js").domestic();
  if (domestic && (inbox || (require(__hooks + "/_edition.js").toolsOnly() && e.record.getString("kind") !== "system"))) return;
  const owner = e.record.getString(inbox ? "recipientId" : "ownerId");
  if (!owner || (inbox && (e.record.getBool("read") || e.record.getBool("deletedForRecipient")))) return;
  e.app.db().newQuery("UPDATE push_devices SET queued={:now}, revision={:rev}, attempts=0 " +
    "WHERE owner={:owner} AND expires>{:now} AND " + (inbox ? "inbox" : "activity") + "=1 " +
    "AND EXISTS(SELECT 1 FROM users WHERE id={:owner} AND youthBand NOT IN ('pending','child','14-15','16-17'))")
    .bind({ now: Date.now(), rev: (domestic ? "cn_" : "") + $security.randomString(18), owner }).execute();
}

function dispatch(app) {
  const now = Date.now();
  app.db().newQuery("DELETE FROM push_devices WHERE expires<={:now}").bind({ now }).execute();
  const secret = String($os.getenv("LEMO_PUSH_SECRET") || "");
  if (secret.length < 32) return;
  // 旧队列把私信和系统提醒合在同一信号中，无法拆分。切站时丢弃可能包含私信的旧信号，
  // 不改用户偏好和站内通知；国内版新入队的系统提醒有专门的版本前缀。
  if (require(__hooks + "/_edition.js").domestic())
    app.db().newQuery("UPDATE push_devices SET queued=0 WHERE queued>0 AND inbox=1 AND revision NOT GLOB 'cn_*'").execute();
  // 发出前复核旧版已入队的提醒，按账号主键查询。
  app.db().newQuery("DELETE FROM push_devices WHERE queued>0 AND EXISTS " +
    "(SELECT 1 FROM users WHERE id=push_devices.owner AND youthBand IN ('pending','child','14-15','16-17'))").execute();
  const rows = app.findRecordsByFilter("push_devices",
    "queued>0 && afterTime<={:now} && expires>{:now}", "queued,id", 30, 0, { now });
  if (!rows.length) return;
  const jobs = rows.map(row => ({ id: row.id, endpoint: row.getString("endpoint") }));
  let results = {};
  try {
    const response = $http.send({
      url: "http://web:3000/api/push/deliver", method: "POST", timeout: 10,
      headers: { "Content-Type": "application/json", "X-Lemo-Push": secret },
      body: JSON.stringify({ jobs }),
    });
    if (response.statusCode === 200) results = response.json.results || {};
  } catch (_) { console.log("[push] 投递服务暂不可用"); }
  for (const row of rows) {
    const status = results[row.id];
    const params = { id: row.id, rev: row.getString("revision") };
    const condition = " WHERE id={:id} AND revision={:rev}";
    if (status === "gone") {
      app.db().newQuery("DELETE FROM push_devices" + condition).bind(params).execute();
      continue;
    }
    const tries = row.getInt("attempts") + 1;
    const done = status === "sent" || tries >= 4;
    app.db().newQuery("UPDATE push_devices SET queued={:q}, attempts={:n}, afterTime={:next}" + condition)
      .bind({ id: params.id, rev: params.rev, q: done ? 0 : row.getInt("queued"), n: status === "sent" ? 0 : tries,
        next: now + (done ? 1 : Math.pow(2, tries)) * 60000 }).execute();
  }
}
module.exports = { queue, dispatch };
