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
    if (path.startsWith("/api/lemo/international/") && !["/api/lemo/international/identity", "/api/lemo/international/people", "/api/lemo/international/history"].includes(path)) throw Error();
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
    e.auth = user;
  } catch { throw new UnauthorizedError("国际版登录已失效"); }
}

// 映射只返回已同意当前版本、仍可使用社区的用户。国内编号不进入社区库。
function people(e) {
  const { ids, direction } = e.requestInfo().body;
  const bridge = require(__hooks + "/_international.js");
  const settings = bridge.setup();
  if (!settings || !Array.isArray(ids) || ids.length > 100 ||
      !["toCommunity", "toDomestic"].includes(direction)) throw new BadRequestError();
  const forward = direction === "toCommunity";
  const column = forward ? "owner" : "subject";
  const result = {};
  for (const id of new Set(ids)) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_]{1,64}$/.test(id)) continue;
    const rows = arrayOf(new DynamicModel({ owner: "", subject: "" }));
    e.app.db().newQuery("SELECT owner,subject FROM lemo_community_consent WHERE " + column +
      "={:id} AND revoked=0 AND revision={:revision}").bind({ id, revision: settings.revision }).all(rows);
    if (rows.length && !bridge.eligibility(e.app.findRecordById("users", rows[0].owner))) {
      result[id] = forward ? rows[0].subject : rows[0].owner;
    }
  }
  return result;
}

function discussion(e, user, target) {
  const result = { visible: false };
  if (!target || typeof target.target !== "string" || !target.target || target.target.length > 160) return result;
  const kind = target.kind;
  if (!["post","owned","mod_part","kit"].includes(kind)) return result;
  try {
    const id = target.target;
    let record;
    if (kind === "post") {
      const rows = e.app.findRecordsByFilter("posts", "legacyId={:id}", "", 2, 0, { id });
      if (rows.length !== 1) return result;
      record = rows[0];
    } else {
      record = e.app.findRecordById(kind === "owned" ? "owned_models" : kind === "kit" ? "kits" : "mod_parts", id);
    }
    if ((kind === "post" || kind === "mod_part") && record.getString("status") !== "published") return result;
    if (kind === "owned") {
      if (!record.getBool("isPublic") || record.getString("reviewKey")) return result;
      result.owner = record.getString("ownerId") === user.id;
      result.closed = record.getBool("commentsClosed");
    }
    if (kind !== "kit" && require(__hooks + "/_youth.js").blocked(e.app, record.getString(kind === "owned" ? "ownerId" : "authorId"))) return result;
    // 只开放原站可公开查阅的讨论对象，不把展柜内容送到境外。
    result.visible = e.app.canAccessRecord(record, e.requestInfo(), record.collection().viewRule);
    if (result.visible && Array.isArray(target.oldParents)) {
      const parents = target.oldParents;
      if (parents.length > 200) return { visible: false };
      const filter = kind === "post" ? "(targetType='' || targetType='post')" : "targetType={:kind}";
      result.validParents = parents.filter(parent => {
        if (typeof parent !== "string" || !parent.startsWith("old_") || parent.length > 180) return false;
        const args = { id, parent: parent.slice(4) };
        if (kind !== "post") args.kind = kind;
        const rows = e.app.findRecordsByFilter("comments", "legacyId={:parent} && postId={:id} && " + filter, "", 2, 0, args);
        return rows.length === 1 && !rows[0].getString("parentId") &&
          e.app.canAccessRecord(rows[0], e.requestInfo(), rows[0].collection().viewRule);
      });
    }
  } catch { return { visible: false }; }
  return result;
}
module.exports = { redeem, authenticate, people, discussion };
