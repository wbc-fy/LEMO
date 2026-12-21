/// <reference path="../pb_data/types.d.ts" />
// 仅允许本人点按。账号、切日和奖励都由服务端决定，与模型调用额度无关。
routerAdd("POST", "/api/lemo/agent/pet-tap", (e) => {
  if (!e.auth || e.auth.collection().name !== "users") return e.json(401, { ok: false });
  const uid = e.auth.id;
  const until = e.auth.getString("bannedUntil");
  if (e.auth.getBool("isBanned") && (!until || Date.parse(until) > Date.now())) {
    return e.json(403, { ok: false });
  }
  let result;
  e.app.runInTransaction((tx) => {
    // 北京时间零点切日。跨设备连点也只能增加五次，满额后不再修改记录。
    const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const changed = tx.db().newQuery(
      "INSERT INTO agent_pet_rewards (id, ownerId, day, today, total) VALUES ({:id}, {:uid}, {:day}, 1, 1) " +
      "ON CONFLICT(ownerId) DO UPDATE SET day = excluded.day, total = total + 1, " +
      "today = CASE WHEN day < excluded.day THEN 1 ELSE today + 1 END " +
      "WHERE day < excluded.day OR (day = excluded.day AND today < 5)"
    ).bind({ id: $security.randomString(15), uid, day }).execute();
    const row = tx.findFirstRecordByFilter("agent_pet_rewards", "ownerId = {:uid}", { uid });
    result = { day, today: row.getInt("today"), total: row.getInt("total"), gain: changed.rowsAffected() };
  });
  return e.json(200, result);
});
