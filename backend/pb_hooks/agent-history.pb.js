/// <reference path="../pb_data/types.d.ts" />
// Next 历史接口只传会话编号。消息和引用同列存储，不改额度账本、偏好和长期记忆。
routerAdd("POST", "/api/lemo/agent/history/delete", (e) => {
  try {
    const user = e.auth;
    if (!user || !user.id || user.collection().name !== "users") return e.json(401, { ok: false });
    const until = user.getString("bannedUntil");
    if (user.getBool("servicePaused") ||
        (user.getBool("isBanned") && !(Date.parse(until.replace(" ", "T")) < Date.now()))) {
      return e.json(403, { ok: false });
    }

    // 与小乐额度接口共用内部凭证。只有本机显式开启时允许缺省。
    const secret = $os.getenv("LEMO_INTERNAL_SECRET");
    if (secret) {
      const key = e.request.header.get("X-Lemo-Internal-Key");
      if (!key || $security.sha256(key) !== $security.sha256(secret)) return e.json(403, { ok: false });
    } else if ($os.getenv("LEMO_INTERNAL_ALLOW_OPEN") !== "1") {
      return e.json(503, { ok: false });
    }

    const cid = (e.requestInfo().body || {}).conversationId;
    if (typeof cid !== "string" || !/^[a-zA-Z0-9]{15}$/.test(cid)) return e.json(400, { ok: false });
    const params = { cid, uid: user.id };
    let deleted = false;
    e.app.runInTransaction((tx) => {
      // 第一条写语句同时核对会话和消息的归属，避免并发删除时先读再写。
      // 主动清消息也兼容尚未安装级联触发器的旧库。
      const messages = tx.db().newQuery(
        "DELETE FROM agent_messages WHERE conversationId = {:cid} AND ownerId = {:uid} " +
        "AND EXISTS (SELECT 1 FROM agent_conversations WHERE id = {:cid} AND ownerId = {:uid})"
      ).bind(params).execute();
      const result = tx.db().newQuery(
        "DELETE FROM agent_conversations WHERE id = {:cid} AND ownerId = {:uid}"
      ).bind(params).execute();
      deleted = result.rowsAffected() === 1;
      if (!deleted && messages.rowsAffected()) throw Error("会话删除未完成");
    });
    // 未命中与跨账号请求同一响应。标记业务 404，避免把后端尚未升级误判为已删除。
    if (!deleted) return e.json(404, { ok: false, code: "conversation_missing" });
    return e.json(200, { ok: true });
  } catch (err) {
    return e.json(503, { ok: false });
  }
});
