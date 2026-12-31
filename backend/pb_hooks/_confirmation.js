// 只在原账号端核验密码。复用现有短票表、会话摘要、撤权与过期清理，跨站只传一次性随机码。
const purposes = ["privacy", "attest", "exportDuty"];
function issue(e) {
  const { purpose, password } = e.requestInfo().body;
  const sid = e.get("lemoWebSession");
  if (!require(__hooks + "/_edition.js").toolsOnly() || !sid ||
      e.request.header.get("Origin") !== $os.getenv("LEMO_COMMUNITY_ORIGIN") ||
      !purposes.includes(purpose) || typeof password !== "string" || !password || password.length > 256)
    throw new ForbiddenError();
  require(__hooks + "/_ratecounters.js").enforce(e, [{
    bucket:"confirm:" + e.auth.id, windowSeconds:300, limitEnv:"LEMO_CONFIRM_LIMIT",
    fallback:12, message:"请稍后再核验",
  }]);
  if (!e.auth.validatePassword(password)) throw new ForbiddenError("请核对当前账号密码");
  const code = $security.randomString(48);
  const changed = e.app.db().newQuery(
    "INSERT INTO lemo_community_tickets(digest,owner,login,credential,revision,stage,expires) " +
    "SELECT {:digest},owner,login,digest,revision,{:stage},MIN(expires,{:limit}) FROM lemo_community_tickets " +
    "WHERE digest={:sid} AND owner={:owner} AND stage='session' AND expires>{:now}"
  ).bind({digest:$security.sha256(code), sid, owner:e.auth.id, stage:"confirm:"+purpose,
    now:Date.now(), limit:Date.now()+60000}).execute();
  if (changed.rowsAffected() !== 1) throw new ForbiddenError();
  return { code };
}

// 先验桥接密钥与原会话，再按用途原子消费。失败只拒绝这次操作，不注销用户。
function consume(app, sid, body) {
  if (!purposes.includes(body.purpose) || typeof body.confirmation !== "string" ||
      !/^[a-zA-Z0-9]{48}$/.test(body.confirmation)) return false;
  return app.db().newQuery("DELETE FROM lemo_community_tickets WHERE digest={:digest} " +
    "AND credential={:sid} AND stage={:stage} AND expires>{:now}")
    .bind({digest:$security.sha256(body.confirmation),sid,stage:"confirm:"+body.purpose,now:Date.now()})
    .execute().rowsAffected() === 1;
}

function valid(e, me, body, purpose) {
  if ($os.getenv("LEMO_EDITION") === "legacy" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1")
    return e.get("lemoConfirmed") === purpose && me.id === e.auth.id;
  return typeof body.password === "string" && !!body.password && body.password.length <= 256 &&
    me.validatePassword(body.password);
}
module.exports = { issue, consume, valid };
