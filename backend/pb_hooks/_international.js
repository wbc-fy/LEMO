// 跳转目的地和接收方完全由国内部署指定。任一告知字段改变都需要重新确认。
function setup() {
  const origin = $os.getenv("LEMO_COMMUNITY_ORIGIN");
  const notice = {
    origin,
    recipient: $os.getenv("LEMO_COMMUNITY_RECIPIENT"),
    region: $os.getenv("LEMO_COMMUNITY_REGION"),
    contact: $os.getenv("LEMO_COMMUNITY_CONTACT"),
    rights: $os.getenv("LEMO_COMMUNITY_RIGHTS"),
    version: $os.getenv("LEMO_COMMUNITY_VERSION"),
  };
  const secret = $os.getenv("LEMO_BRIDGE_SECRET");
  const local = $os.getenv("LEMO_INTERNAL_ALLOW_OPEN") === "1" && /^http:\/\/localhost:\d{1,5}$/.test(origin);
  if ($os.getenv("LEMO_EDITION") !== "cn" || !/^[!-~]{32,256}$/.test(secret) || /[<>]/.test(secret) ||
      (origin !== "https://lemo67.net" && !local) ||
      Object.values(notice).some(v => !v || !v.trim() || v.includes("<") || v.length > 500)) return null;
  return { secret, notice, revision: $security.sha256("full-site-v1:" + JSON.stringify(notice)) };
}

function eligibility(user) {
  if (!user || user.getBool("servicePaused") || ["sample", "test"].includes(user.getString("accountClass")))
    return "此账号无法开通国际社区";
  const until = Date.parse(user.getString("bannedUntil"));
  if (user.getBool("isBanned") && (!Number.isFinite(until) || until > Date.now())) return "账号已被限制";
  if (user.getString("youthBand") !== "adult") return "仅向已完成成年确认的用户开放";
  if (!require(__hooks + "/_phoneGate.js").bound(user)) return "请先在账号与隐私中完成手机绑定";
  return "";
}

function readConsent(app, owner) {
  const rows = arrayOf(new DynamicModel({ revision: "", revoked: 0 }));
  app.db().newQuery("SELECT revision,revoked FROM lemo_community_consent WHERE owner={:owner}")
    .bind({ owner }).all(rows);
  return rows.length && !rows[0].revoked ? rows[0].revision : "";
}

function account(e) {
  const { action, revision } = e.requestInfo().body || {};
  const owner = e.auth.id;
  const login = $security.sha256(e.request.header.get("Authorization").replace(/^Bearer\s+/i, ""));
  const now = Date.now();
  const settings = setup();
  if (action === "status") {
    const previous = readConsent(e.app, owner);
    return {
      notice: settings ? settings.notice : null,
      revision: settings ? settings.revision : "",
      accepted: !!settings && previous === settings.revision,
      active: !!previous,
      reason: eligibility(e.auth),
    };
  }
  if (!["issue", "accept", "revoke", "logout"].includes(action)) throw new BadRequestError();
  let response = { ok: true };
  e.app.runInTransaction(tx => {
    const exec = (s, values) => tx.db().newQuery(s).bind(values).execute();
    if (action === "logout") {
      exec("DELETE FROM lemo_community_tickets WHERE owner={:owner} AND login={:login} AND stage!='closed'", { owner, login });
      // 同一登录的旧标签可能还有内存令牌。退出后拒绝它再次领票，其他设备和新登录不受影响。
      if (readConsent(tx, owner)) {
        const expires = now + e.auth.collection().authToken.duration * 1000;
        exec("INSERT OR IGNORE INTO lemo_community_tickets(digest,owner,login,credential,revision,stage,expires) " +
          "VALUES({:login},{:owner},{:login},'','','closed',{:expires})", { owner, login, expires });
      }
      return;
    }
    const closed = new DynamicModel({ n: 0 });
    tx.db().newQuery("SELECT count(*) n FROM lemo_community_tickets WHERE digest={:login} AND stage='closed' AND expires>{:now}")
      .bind({ login, now }).one(closed);
    if (closed.n) throw new ForbiddenError("登录状态已变化，请重新进入");
    if (action === "revoke") {
      exec("UPDATE lemo_community_consent SET revoked={:now} WHERE owner={:owner} AND revoked=0", { owner, now });
      exec("DELETE FROM lemo_community_tickets WHERE owner={:owner} AND stage!='closed'", { owner });
      return;
    }
    if (!settings || revision !== settings.revision) throw new ForbiddenError("请重新查看国际社区说明");
    const user = tx.findRecordById("users", owner);
    const reason = eligibility(user);
    if (reason) throw new ForbiddenError(reason);
    if (action === "accept") {
      exec("DELETE FROM lemo_community_tickets WHERE owner={:owner} AND stage!='closed'", { owner });
      exec("INSERT INTO lemo_community_consent(owner,subject,revision,accepted) VALUES({:owner},{:subject},{:revision},{:now}) " +
        "ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,accepted=excluded.accepted,revoked=0",
        { owner, subject: $security.randomString(32), revision, now });
    } else if (readConsent(tx, owner) !== revision) throw new ForbiddenError("请先确认国际社区数据处理说明");
    // 每次签发只替换本次登录的待兑换码。清理过期登录，限制存活票据数。
    exec("DELETE FROM lemo_community_tickets WHERE owner={:owner} AND (expires<={:now} OR (login={:login} AND stage='code'))", { owner, now, login });
    exec("DELETE FROM lemo_community_tickets WHERE digest IN (SELECT digest FROM lemo_community_tickets WHERE owner={:owner} AND stage IN ('code','session') ORDER BY expires DESC LIMIT -1 OFFSET 15)", { owner });
    const code = $security.randomString(48);
    exec("INSERT INTO lemo_community_tickets(digest,owner,login,credential,revision,stage,expires) " +
      "VALUES({:digest},{:owner},{:login},{:credential},{:revision},'code',{:expires})",
      { digest: $security.sha256(code), owner, login, credential: $security.sha256(user.tokenKey()), revision, expires: now + 60000 });
    response = { code };
  });
  return response;
}

// 一次性票据按摘要、状态和授权版本匹配。每个社区请求重新核对原账号，不能持旧授权继续使用。
function verify(e, exchange) {
  const settings = setup();
  const key = e.request.header.get("X-Lemo-Bridge");
  if (!settings || e.request.header.get("Origin") || !key ||
      !$security.equal($security.sha256(key), $security.sha256(settings.secret))) throw new ForbiddenError();
  // 仅给明确启用双站账号的受信服务审核用。没有用户会话时只回答指定主体的当下资格，
  // 不返回账号编号、绑定凭证、角色或登录态。验桥密钥和禁止浏览器直连沿用上方同一入口。
  const body = e.requestInfo().body;
  if (!exchange && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && Object.keys(body).length === 1 &&
      typeof body.reviewOwned === "string") return require(__hooks + "/_sharedOwned.js").prove(e, settings, body.reviewOwned);
  if (!exchange && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && Object.keys(body).length === 1 &&
      typeof body.reviewSubject === "string" && /^[a-zA-Z0-9]{32}$/.test(body.reviewSubject)) {
    const owners = arrayOf(new DynamicModel({ owner:"" }));
    e.app.db().newQuery("SELECT owner FROM lemo_community_consent WHERE subject={:subject} AND revoked=0 AND revision={:revision}")
      .bind({ subject:body.reviewSubject, revision:settings.revision }).all(owners);
    if (!owners.length || eligibility(e.app.findRecordById("users",owners[0].owner))) throw new ForbiddenError();
    return { subject:body.reviewSubject, paused:require(__hooks + "/_patrol.js").config(e.app).mode === "stop" };
  }
  const value = body[exchange ? "code" : "token"];
  if (typeof value !== "string" || !/^[a-zA-Z0-9]{48}$/.test(value)) throw new ForbiddenError();
  const digest = $security.sha256(value);
  let out;
  function read(app) {
    const rows = arrayOf(new DynamicModel({ owner: "", subject: "", credential: "" }));
    app.db().newQuery("SELECT t.owner,c.subject,t.credential FROM lemo_community_tickets t " +
      "JOIN lemo_community_consent c ON c.owner=t.owner AND c.revision=t.revision AND c.revoked=0 " +
      "WHERE t.digest={:digest} AND t.expires>{:now} AND t.stage={:stage} AND t.revision={:revision}")
      .bind({ digest, now: Date.now(), stage: exchange ? "code" : "session", revision: settings.revision }).all(rows);
    if (!rows.length) throw new ForbiddenError();
    const row = rows[0];
    const user = app.findRecordById("users", row.owner);
    if (eligibility(user) || row.credential !== $security.sha256(user.tokenKey())) throw new ForbiddenError();
    out = { subject: row.subject, admin: user.getBool("isAdmin") };
    if (!exchange) {
      out.paused = require(__hooks + "/_patrol.js").config(app).mode === "stop";
      const body = e.requestInfo().body;
      if (body.profile === true && $os.getenv("LEMO_SHARED_ACCOUNT") === "1")
        out.profile = require(__hooks + "/_sharedProfile.js").read(user);
      if (body.discussion) Object.assign(out, require(__hooks + "/_webSession.js").discussion(e, user, body.discussion));
      if (body.signout === true) {
        app.db().newQuery("DELETE FROM lemo_community_tickets WHERE digest={:digest} OR (stage='web' AND credential={:digest})")
          .bind({ digest }).execute();
        return;
      }
      if (body.web === true) {
        const webCode = $security.randomString(48);
        const sql = "INSERT INTO lemo_community_tickets(digest,owner,login,credential,revision,stage,expires) " +
          "SELECT {:proof},owner,login,digest,revision,'web',MIN(expires,{:limit}) FROM lemo_community_tickets WHERE digest={:digest}";
        app.db().newQuery("DELETE FROM lemo_community_tickets WHERE stage='web' AND credential={:digest} AND digest IN " +
          "(SELECT digest FROM lemo_community_tickets WHERE stage='web' AND credential={:digest} ORDER BY expires DESC LIMIT -1 OFFSET 4)")
          .bind({ digest }).execute();
        app.db().newQuery(sql).bind({ proof: $security.sha256(webCode), digest, limit: Date.now()+60000 }).execute();
        out.webCode = webCode;
        return;
      }
      const author = body.author;
      if (typeof author === "string" && /^[a-zA-Z0-9]{32}$/.test(author) && out.admin) {
        const authors = arrayOf(new DynamicModel({ owner: "" }));
        app.db().newQuery("SELECT owner FROM lemo_community_consent WHERE subject={:author} AND revoked=0 AND revision={:revision}")
          .bind({ author, revision: settings.revision }).all(authors);
        out.publishable = authors.length > 0 && !eligibility(app.findRecordById("users", authors[0].owner));
      }
      const peer = e.requestInfo().body.recipient;
      if (typeof peer === "string" && /^[a-zA-Z0-9]{32}$/.test(peer)) {
        const receiver = arrayOf(new DynamicModel({ owner: "" }));
        app.db().newQuery("SELECT owner FROM lemo_community_consent WHERE subject={:peer} AND revoked=0 AND revision={:revision}")
          .bind({ peer, revision: settings.revision }).all(receiver);
        out.allowed = false;
        if (receiver.length && !eligibility(app.findRecordById("users", receiver[0].owner))) {
          const blocked = new DynamicModel({ n: 0 });
          app.db().newQuery("SELECT count(*) n FROM user_blocks WHERE (blockerId={:me} AND blockedId={:them}) OR (blockerId={:them} AND blockedId={:me})")
            .bind({ me: row.owner, them: receiver[0].owner }).one(blocked);
          out.allowed = !blocked.n;
        }
      }
    } else {
      const token = $security.randomString(48);
      const changed = app.db().newQuery("UPDATE lemo_community_tickets SET digest={:next},stage='session',expires={:expires} " +
        "WHERE digest={:digest} AND stage='code'").bind({ digest, next: $security.sha256(token), expires: Date.now() + 30 * 60000 }).execute();
      if (changed.rowsAffected() !== 1) throw new ForbiddenError();
      out.token = token;
    }
  }
  if (exchange || e.requestInfo().body.web === true || e.requestInfo().body.signout === true) e.app.runInTransaction(read);
  else read(e.app);
  return out;
}

module.exports = { account, verify, setup, eligibility };
