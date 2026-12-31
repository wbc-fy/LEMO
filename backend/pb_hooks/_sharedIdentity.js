// 只在独立的完整原站实例使用。国内只提供一次性授权及每次请求的资格核验。
const root = "/api/lemo/international/";
const ticket = value => typeof value === "string" && /^[a-zA-Z0-9]{48}$/.test(value);
function config(e) {
  const origin = $os.getenv("LEMO_COMMUNITY_ORIGIN");
  const issuer = $os.getenv("LEMO_PB_ORIGIN");
  const secret = $os.getenv("LEMO_BRIDGE_SECRET");
  const local = $os.getenv("LEMO_INTERNAL_ALLOW_OPEN") === "1" &&
    /^http:\/\/localhost:[1-9]\d{0,4}$/.test(origin) && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(issuer);
  const from = e?.request.header.get("Origin");
  if ($os.getenv("LEMO_EDITION") !== "legacy" || $os.getenv("LEMO_SHARED_ACCOUNT") !== "1" ||
      (!local && (origin !== "https://lemo67.net" || issuer !== "https://api.lemo67.com")) ||
      (from && from !== origin) || !/^[!-~]{32,256}$/.test(secret) || /[<>]/.test(secret)) throw new ForbiddenError();
  return { issuer, origin, secret, namespace:"full-pb:" + issuer };
}

function call(cfg, endpoint, body) {
  const res = $http.send({ url:cfg.issuer + root + endpoint, method:"POST", timeout:4,
    headers:{ "X-Lemo-Bridge":cfg.secret, "Content-Type":"application/json" }, body:JSON.stringify(body) });
  const data = res.json;
  if (res.statusCode !== 200 || typeof data?.subject !== "string" || !/^[a-zA-Z0-9]{32}$/.test(data.subject) ||
      (body.reviewSubject === undefined && body.reviewOwned === undefined && typeof data.admin !== "boolean") ||
      (endpoint === "check" && typeof data.paused !== "boolean")) throw new ForbiddenError();
  return data;
}

// 仅复用现有身份映射表，独立命名空间不能命中国内授权记录。原站 users.id 在本地生成。
function mapping(app, cfg, subject, profile) {
  const rows = arrayOf(new DynamicModel({ owner:"", revision:"", revoked:0 }));
  app.db().newQuery("SELECT owner,revision,revoked FROM lemo_community_consent WHERE subject={:subject}")
    .bind({ subject }).all(rows);
  if (rows.length) {
    if (rows[0].revision !== cfg.namespace || rows[0].revoked) throw new ForbiddenError();
    const user = app.findRecordById("users", rows[0].owner);
    if (profile && require(__hooks + "/_sharedProfile.js").apply(user,profile)) app.save(user);
    return user;
  }
  if (!profile) throw new ForbiddenError();
  const user = new Record(app.findCollectionByNameOrId("users"));
  require(__hooks + "/_sharedProfile.js").apply(user,profile);
  user.set("youthBand", "adult");
  user.setRandomPassword();
  app.save(user);
  app.db().newQuery("INSERT INTO lemo_community_consent(owner,subject,revision,accepted) VALUES({:owner},{:subject},{:revision},{:now})")
    .bind({ owner:user.id, subject, revision:cfg.namespace, now:Date.now() }).execute();
  return user;
}

function eligible(user) {
  // 仅挂在当前请求里的记录上，不能给 users 保存手机号或绑定凭据。
  user.setRaw("_lemoSharedBound", true);
  user.hide("_lemoSharedBound");
  if (user.getBool("platformSample") ||
      require(__hooks + "/_international.js").eligibility(user)) throw new ForbiddenError();
}

// 审核可能晚于作者退出。用数据库中的映射核对国内当前授权，不能沿用投稿时的临时资格。
function reviewAuthor(app, user) {
  try {
    const cfg = config();
    const row = new DynamicModel({ subject:"" });
    app.db().newQuery("SELECT subject FROM lemo_community_consent WHERE owner={:owner} AND revision={:revision} AND revoked=0")
      .bind({ owner:user.id, revision:cfg.namespace }).one(row);
    const proof = call(cfg,"check",{ reviewSubject:row.subject });
    if (proof.subject !== row.subject || proof.paused) throw Error();
    eligible(user);
  } catch { throw new ForbiddenError("无法确认作者当前资格"); }
}

function key(cfg, user) {
  return $security.hs256(JSON.stringify([cfg.namespace, cfg.origin, user.id, user.tokenKey()]), cfg.secret).slice(0,32);
}

module.exports = { root, config, call, mapping, ticket, eligible, reviewAuthor, key };
