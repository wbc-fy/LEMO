/// <reference path="../pb_data/types.d.ts" />
// 成长任务取当前身份下仍然有效的作品，不接收客户端分值或目标用户。
routerAdd("GET", "/api/lemo/growth", e => {
  const counts = new DynamicModel({ notes: 0, parts: 0, models: 0, sets: 0 });
  e.app.db().newQuery(
    "SELECT (SELECT count(*) FROM posts WHERE authorId={:me} AND status='published' AND isAd=0) AS notes," +
    "(SELECT count(*) FROM mod_parts WHERE authorId={:me} AND status='published') AS parts," +
    "(SELECT count(*) FROM owned_models WHERE ownerId={:me}) AS models," +
    "(SELECT count(*) FROM collection_sets WHERE ownerId={:me}) AS sets"
  ).bind({ me: e.auth.id }).one(counts);
  return e.json(200, counts);
}, $apis.requireAuth("users"));

// 运营看板仅返回汇总，不返回设备地址、账号、消息或风控指纹。
routerAdd("GET", "/api/lemo/admin/community", e => {
  if (!e.auth.getBool("isAdmin") || e.auth.getBool("isBanned")) throw new ForbiddenError("需要管理员权限");
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const start = Date.parse(day + "T00:00:00Z") - 13 * 86400000;
  const daily = arrayOf(new DynamicModel({ day: "", posts: 0, authors: 0 }));
  e.app.db().newQuery(
    "SELECT substr(created,1,10) AS day, count(*) AS posts, count(DISTINCT nullif(authorId,'')) AS authors " +
    "FROM posts WHERE created >= {:start} AND status='published' AND isAd=0 AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=posts.authorId AND u.accountClass IN ('sample','test')) GROUP BY day ORDER BY day"
  ).bind({ start: new Date(start).toISOString().slice(0, 10) }).all(daily);
  const health = new DynamicModel({ blocked: 0, subscriptions: 0, queued: 0, failures: 0, reports: 0 });
  e.app.db().newQuery(
    "SELECT (SELECT coalesce(sum(count),0) FROM rate_counters WHERE bucket='risk:blocked' AND windowStart >= {:day}) AS blocked," +
    "(SELECT count(*) FROM reports WHERE created >= {:day}) AS reports," +
    "count(*) AS subscriptions, count(CASE WHEN queued>0 THEN 1 END) AS queued, " +
    "count(CASE WHEN attempts>=4 THEN 1 END) AS failures FROM push_devices WHERE expires>{:now}"
  ).bind({ day, now }).one(health);
  const groups = require(__hooks + "/_accountControls.js").stats(e.app);
  return e.json(200, { day, daily, health, groups });
}, $apis.requireAuth("users"));
