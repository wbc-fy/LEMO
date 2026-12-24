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
    /* R-12 复审：关注限流（账号 30/小时、目标 200/小时，可用 LEMO_LIMIT_* 覆盖）。
       计数落独立原子表 rate_counters——不再数 follows 业务记录：
       取消关注/管理员删行后计数不会归零，不存在「删了再关注」绕过。 */
    const target = e.record.getString("targetId");
    const youth=require(__hooks+"/_youth.js");
    require(__hooks+"/_phoneGate.js").check(e.auth);
    if(youth.blocked(e.app,target))throw new ForbiddenError("对方不接受关注");
    try {
      const rates = require(__hooks + "/_ratecounters.js");
      rates.enforce(e, [
        {
          bucket: "follow:user:" + e.auth.id,
          windowSeconds: 60 * 60,
          limitEnv: "LEMO_LIMIT_FOLLOW_PER_HOUR",
          fallback: 30,
          message: "关注太频繁，请稍后再试",
        },
        {
          bucket: "follow:target:" + target,
          windowSeconds: 60 * 60,
          limitEnv: "LEMO_LIMIT_FOLLOW_TARGET_PER_HOUR",
          fallback: 200,
          message: "这个账号的关注太频繁，请稍后再试",
        },
      ]);
    } catch (err) {
      if (err && err.status === 429) throw err;
      console.log("[follows] 关注限流检查异常，拒绝: " + err);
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
  require(__hooks + "/_patrol.js").guard(e.app, "reaction");
  e.next();
}, "follows");
