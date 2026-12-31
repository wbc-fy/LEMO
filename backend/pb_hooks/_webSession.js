// 国际网页只取得依附于原授权的临时访问权。不能续期、改密或用它签发新会话。
function findSession(app, digest) {
  const bridge = require(__hooks + "/_international.js");
  const settings = bridge.setup();
  if (!settings) throw new ForbiddenError();
  const row = new DynamicModel({ owner: "", credential: "", subject: "", expires: 0 });
  app.db().newQuery("SELECT t.owner,t.credential,t.expires,c.subject FROM lemo_community_tickets t " +
    "JOIN lemo_community_consent c ON c.owner=t.owner AND c.revision=t.revision AND c.revoked=0 " +
    "WHERE t.digest={:digest} AND t.stage='session' AND t.expires>{:now} AND t.revision={:revision}")
    .bind({ digest, now: Date.now(), revision: settings.revision }).one(row);
  const user = app.findRecordById("users", row.owner);
  if (bridge.eligibility(user) || row.credential !== $security.sha256(user.tokenKey())) throw new ForbiddenError();
  return { user, subject: row.subject, expires: row.expires };
}

function redeem(e) {
  const origin = e.request.header.get("Origin");
  const code = e.requestInfo().body.webCode;
  if (!origin || origin !== $os.getenv("LEMO_COMMUNITY_ORIGIN") || typeof code !== "string" ||
      !/^[a-zA-Z0-9]{48}$/.test(code)) throw new ForbiddenError();
  let reply;
  try {
    e.app.runInTransaction(app => {
      const row = new DynamicModel({ credential: "" });
      const value = { digest: $security.sha256(code), now: Date.now() };
      app.db().newQuery("SELECT credential FROM lemo_community_tickets WHERE stage='web' AND digest={:digest} AND expires>{:now}")
        .bind(value).one(row);
      const digest = row.credential;
      const { user, subject, expires } = findSession(app, digest);
      const changed = app.db().newQuery("DELETE FROM lemo_community_tickets WHERE stage='web' AND digest={:digest}")
        .bind({ digest: value.digest }).execute();
      if (changed.rowsAffected() !== 1) throw new ForbiddenError();
      // 单独签名，不是 PocketBase 的常规登录令牌。只经本机中间件判定。
      const ttl = Math.floor((expires - Date.now()) / 1000);
      if (ttl < 1) throw new ForbiddenError();
      const token = "lweb_" + $security.createJWT({ sid: digest, aud: "lemo-web" }, "web/" + user.tokenKey(), ttl);
      reply = { token, subject, record: user.publicExport() };
    });
  } catch { throw new ForbiddenError(); }
  return reply;
}

function authenticate(e, token) {
  try {
    const origin = e.request.header.get("Origin");
    if (origin && origin !== $os.getenv("LEMO_COMMUNITY_ORIGIN")) throw Error();
    const jwt = token.slice(5);
    const { sid } = $security.parseUnverifiedJWT(jwt);
    if (typeof sid !== "string" || !/^[0-9a-f]{64}$/.test(sid)) throw Error();
    const { user } = findSession(e.app, sid);
    const claims = $security.parseJWT(jwt, "web/" + user.tokenKey());
    if (claims.sid !== sid || claims.aud !== "lemo-web") throw Error();
    const path = e.request.url.path;
    if (path.startsWith("/api/lemo/international/") && path !== "/api/lemo/international/identity") throw Error();
    if (/\/auth-|\/request-|\/confirm-/.test(path) || path.startsWith("/api/batch") ||
        (path.startsWith("/api/collections/") && !path.includes("/records"))) throw Error();
    // 不能通过委托令牌接管原账号。个人资料、头像继续使用原有规则。
    if (path.startsWith("/api/collections/") && e.request.method === "PATCH") {
      const collection = path.split("/")[3];
      if (collection === "users" || collection === user.collection().id) {
        const data = e.requestInfo().body;
        if (Object.keys(data).some(k => /password|email|tokenkey|verified/i.test(k))) throw Error();
      }
    }
    e.set("lemoWebSession", sid);
    e.auth = user;
  } catch { throw new UnauthorizedError("国际版登录已失效"); }
}

module.exports = { redeem, authenticate };
