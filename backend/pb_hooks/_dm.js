// REST 与幂等路由共用原子计数器，未获回复的会话额外限流。
function enforce(e, rrec) {
  const rates = require(__hooks + "/_ratecounters.js");
  const risk = require(__hooks + "/_communitylimits.js");
  const entries = [
    {
      bucket: "dm:user:" + e.auth.id,
      windowSeconds: 60,
      limitEnv: "LEMO_LIMIT_DM_PER_MIN",
      fallback: 20,
      message: "私信发送太频繁，请稍后再试",
    },
  ];
  const recipientId = rrec.getString("recipientId") || "";
  if (recipientId) {
    entries.push({
      bucket: "dm:peer:" + e.auth.id + ":" + recipientId,
      windowSeconds: 60 * 60,
      limitEnv: "LEMO_LIMIT_DM_PEER_PER_HOUR",
      fallback: 60,
      message: "给这位用户的私信太频繁，请稍后再试",
    });
  }
  if (
    recipientId &&
    !e.app.findRecordsByFilter("private_messages", "senderId={:peer} && recipientId={:me}", "", 1, 0, {
      peer: recipientId,
      me: e.auth.id,
    }).length
  ) {
    entries.push({
      bucket: "dm:unanswered:" + e.auth.id + ":" + recipientId,
      windowSeconds: 3600,
      limitEnv: "LEMO_LIMIT_DM_UNANSWERED",
      fallback: 3,
      message: "请等对方回复后再发消息",
    });
  }
  rates.enforce(e, entries.concat(risk.duplicate({ auth: e.auth, record: rrec }, "private_messages")));
}
module.exports = { enforce };
