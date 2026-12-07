/// <reference path="../pb_data/types.d.ts" />

/** 按本人拉黑权限过滤，不查询对方的私有拉黑状态。 */
routerAdd("GET", "/api/lemo/my-follows", (e) => {
  const me = e.auth.id;
  const rows = arrayOf(new DynamicModel({
    id: "", direction: "", name: "", handle: "", bio: "", avatar: "", avatarStyle: "", official: 0,
  }));
  e.app.db().newQuery(`
    WITH relations AS (
      SELECT id, targetId AS userId, 'following' AS direction, created
      FROM follows WHERE ownerId = {:me}
      UNION ALL
      SELECT id, ownerId AS userId, 'followers' AS direction, created
      FROM follows WHERE targetId = {:me}
    )
    SELECT u.id, r.direction, u.name, u.handle, u.bio, u.avatar,
      COALESCE(CAST(u.avatarStyle AS TEXT), '') AS avatarStyle, u.official
    FROM relations AS r
    INNER JOIN users AS u ON u.id = r.userId
    WHERE r.userId != {:me} AND NOT EXISTS (
      SELECT 1 FROM user_blocks AS b
      WHERE b.blockerId = {:me} AND b.blockedId = r.userId
    )
    ORDER BY r.created DESC, r.id DESC
  `).bind({ me }).all(rows);
  const following = [];
  const followers = [];
  for (const row of rows) {
    let avatarStyle = null;
    try { avatarStyle = JSON.parse(row.avatarStyle); } catch (_) { /* 空值使用默认头像 */ }
    const person = {
      id: row.id, name: row.name, handle: row.handle, bio: row.bio,
      avatar: row.avatar, avatarStyle, official: Boolean(row.official),
      collectionName: "users",
    };
    if (row.direction === "following") following.push(person);
    else followers.push(person);
  }
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, { following, followers });
}, $apis.requireAuth("users"));

/** 关系可见性发生变化后，旧页面也不能再向不可关注的用户写入关系。 */
onRecordCreateRequest((e) => {
  if (e.auth && !e.auth.isSuperuser()) {
    let banned = false;
    try {
      if (e.auth.getBool("isBanned")) {
        const until = e.auth.getString("bannedUntil") || "";
        const now = new Date().toISOString().slice(0, 19).replace("T", " ");
        banned = !until || until >= now;
      }
    } catch (err) {
      console.log("[security] 封禁判定异常，拒绝: " + err);
      throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
    }
    if (banned) throw new BadRequestError("账号已被封禁", null);
    /* R-12：关注限流（账号默认 30/小时、目标默认 200/小时，可用 LEMO_LIMIT_* 覆盖）。 */
    const lim = (key, fallback) => {
      const raw = Number($os.getenv(key) || "");
      return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
    };
    const perHour = lim("LEMO_LIMIT_FOLLOW_PER_HOUR", 30);
    const targetPerHour = lim("LEMO_LIMIT_FOLLOW_TARGET_PER_HOUR", 200);
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString().replace("T", " ");
    const target = e.record.getString("targetId");
    try {
      const recent = e.app.findRecordsByFilter(
        "follows", "ownerId={:u} && created>={:t}", "", perHour + 1, 0,
        { u: e.auth.id, t: hourAgo }
      );
      if (recent.length >= perHour) throw new ApiError(429, "关注太频繁，请稍后再试");
      const targetRecent = e.app.findRecordsByFilter(
        "follows", "targetId={:t} && created>={:s}", "", targetPerHour + 1, 0,
        { t: target, s: hourAgo }
      );
      if (targetRecent.length >= targetPerHour) throw new ApiError(429, "这个账号的关注太频繁，请稍后再试");
    } catch (err) {
      if (err && err.status === 429) throw err;
      console.log("[follows] 关注限流查询异常，拒绝: " + err);
      throw new ApiError(503, "暂时无法校验操作频率，请稍后重试");
    }
    const me = e.auth.id;
    const rows = e.app.findRecordsByFilter(
      "users", "id = {:target}", "", 1, 0, { target }
    );
    const blocks = e.app.findRecordsByFilter(
      "user_blocks",
      "blockerId = {:me} && blockedId = {:target}",
      "", 1, 0, { me, target }
    );
    if (me === target || !rows.length || blocks.length) throw new BadRequestError("当前无法关注该用户");
  }
  e.next();
}, "follows");
