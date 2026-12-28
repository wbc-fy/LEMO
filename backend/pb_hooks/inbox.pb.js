/// <reference path="../pb_data/types.d.ts" />

/** 以会话为单位分页。先按本人可见性筛消息，再计算最新消息和未读数。 */
routerAdd("GET", "/api/lemo/messages/conversations", (e) => {
  require(__hooks + "/_edition.js").guardMessages();
  const me = e.auth.id;
  const query = e.requestInfo().query || {};
  const time = query.time || "";
  const id = query.id || "";
  if (Boolean(time) !== Boolean(id) || time.length > 40 || id.length > 32) {
    return e.json(400, { error: "会话分页位置无效" });
  }
  const rows = arrayOf(new DynamicModel({
    peerId: "", lastMessageId: "", lastMessage: "", lastTime: "", unread: 0,
    name: "", handle: "", avatar: "", avatarStyle: "",
  }));
  e.app.db().newQuery(`
    WITH visible AS (
      SELECT id, recipientId AS peerId, text, created, 0 AS unread
      FROM private_messages WHERE senderId = {:me} AND deletedForSender = 0 AND recipientId != {:me}
      UNION ALL
      SELECT id, senderId AS peerId, text, created, (read = 0) AS unread
      FROM private_messages WHERE recipientId = {:me} AND deletedForRecipient = 0
    ),
    ranked AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY peerId ORDER BY created DESC, id DESC) AS rank,
        SUM(unread) OVER (PARTITION BY peerId) AS unreadTotal
      FROM visible
    )
    SELECT r.peerId, r.id AS lastMessageId, r.text AS lastMessage, r.created AS lastTime, r.unreadTotal AS unread,
      COALESCE(u.name, '') AS name, COALESCE(u.handle, '') AS handle,
      COALESCE(u.avatar, '') AS avatar, COALESCE(CAST(u.avatarStyle AS TEXT), '') AS avatarStyle
    FROM ranked AS r LEFT JOIN users AS u ON u.id = r.peerId
    WHERE r.rank = 1 AND ({:time} = '' OR (r.created, r.id) < ({:time}, {:id}))
    ORDER BY r.created DESC, r.id DESC
    LIMIT 31
  `).bind({ me, time, id }).all(rows);
  const items = rows.slice(0, 30).map((row) => {
    let avatarStyle = null;
    try { avatarStyle = JSON.parse(row.avatarStyle); } catch (_) { /* 无预设时由头像组件回落 */ }
    return {
      peerId: row.peerId, lastMessageId: row.lastMessageId, lastMessage: row.lastMessage,
      lastTime: row.lastTime, unread: row.unread,
      peer: row.handle || row.name || row.avatar ? {
        id: row.peerId, name: row.name, handle: row.handle, avatar: row.avatar, avatarStyle, collectionName: "users",
      } : null,
    };
  });
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, { items, hasMore: rows.length > 30 });
}, $apis.requireAuth("users"));
