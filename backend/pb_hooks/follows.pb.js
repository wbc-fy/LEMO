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
    const me = e.auth.id;
    const target = e.record.getString("targetId");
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
