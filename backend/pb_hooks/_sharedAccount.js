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

function redeem(e) {
  try {
    const cfg = config(e);
    const body = e.requestInfo().body;
    if (e.request.header.get("Origin") !== cfg.origin || Object.keys(body).length !== 1 || !ticket(body.code))
      throw new ForbiddenError();
    const { subject, token } = call(cfg, "exchange", { code:body.code });
    if (!ticket(token)) throw new ForbiddenError();
    const reply = call(cfg, "check", { token, web:true, profile:true });
    if (reply.subject !== subject || !reply.profile || !ticket(reply.webCode)) throw new ForbiddenError();
    let result;
    e.app.runInTransaction(app => {
      const user = mapping(app,cfg,subject,reply.profile);
      eligible(user);
      const proof = $security.encrypt(token,key(cfg,user));
      // 国内工具令牌已签名的 sid 就是这份会话摘要。恢复时可核验配对，不共享明文凭据。
      const signed = $security.createJWT({ aud:"lemo-full", subject, proof, toolSid:$security.sha256(token) }, "full/" + user.tokenKey(), 1800);
      result = { token:"lweb_" + signed, record:user.publicExport(), subject, webCode:reply.webCode };
    });
    return result;
  } catch { throw new ForbiddenError("无法确认当前登录"); }
}

// posts.kitId 和 comments.kitRecord 是本库外键。仅向公开目录核对 ID，
// 不带令牌、用户、标题或图片。正式名称和图片始终由工具端提供。
function withKit(e, id) {
  if (!/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("型号编号无效");
  // 入口中间件已验来源和用户。记录事件只需要固定的签发端地址。
  const cfg = config();
  try {
    const result = $http.send({ method:"GET", timeout:4,
      url:cfg.issuer + "/api/collections/kits/records/" + id + "?fields=id" });
    if (result.statusCode !== 200 || result.json?.id !== id) throw Error();
  } catch { throw new BadRequestError("无法确认公开型号，未保存"); }
  const app = e.app;
  // 仅第一次关联建立关系目标。已存在的型号不更新，不覆盖既有字段。
  if (app.findRecordsByFilter("kits","id={:id}","",1,0,{id}).length) return e.next();
  try {
    app.runInTransaction(tx => {
      if (!tx.findRecordsByFilter("kits","id={:id}","",1,0,{id}).length) {
        const link = new Record(tx.findCollectionByNameOrId("kits"));
        link.set("id",id);
        link.set("name","共享型号 " + id);
        tx.save(link);
      }
      e.app = tx;
      e.next();
    });
  } finally { e.app = app; }
}

// 共享模式下普通国内登录仍走既有规则。仅限制委托工具票及完整站实例。
// 先由 PB 解析真实集合，避免 records 和 files 改用内部集合编号后越界。
const toolCollections = new Set([
  "kits", "kit_prices", "kit_quote_reviews", "kit_requests", "kit_tag_audits", "kit_tag_proposals",
  "kit_tag_definitions", "kit_tag_decisions",
  "build_models", "build_sessions", "cabinet_stages", "collection_sets", "owned_albums",
  "owned_model_parts", "owned_models", "virtual_collectibles",
]);
function partition(e, tools) {
  const path = e.request.url.path;
  const method = e.request.method;
  const read = method === "GET" || method === "HEAD";
  if (path === "/api/health" || path === root+"identity" || path === "/api/lemo/sms/status") return;
  if (path === "/api/lemo/self-flags" && read) return;
  if (path === "/api/lemo/youth") {
    const body = e.requestInfo().body;
    if (tools && method === "POST" && body.accountId === e.auth.id &&
        ["status","minute","discover"].includes(body.action)) return;
    throw new ForbiddenError();
  }
  if (path === "/api/files/token") {
    if (!tools || method !== "POST") throw new ForbiddenError();
    return;
  }
  const collection = /^\/api\/(collections|files)\/([^/]+)\//.exec(path);
  if (collection) {
    let name;
    try { name = e.app.findCollectionByNameOrId(collection[2]).name; }
    catch { throw new ForbiddenError(); }
    if (!tools && collection[1] === "collections" && e.request.url.query().get("expand"))
      throw new ForbiddenError();
    if (name === "users") {
      if (tools && !read) throw new ForbiddenError();
      return name;
    }
    if (name === "cabinet_journals" || name === "cabinet_objects" || toolCollections.has(name) !== tools) throw new ForbiddenError();
    return name;
  }
  const toolPath = path.startsWith("/api/lemo/cabinet/") || path.startsWith("/api/lemo/patrol/album/") ||
    ["/api/lemo/kit-dealers","/api/lemo/kit-market","/api/lemo/kit-tags","/api/lemo/kit-image-holds"].includes(path);
  if (tools !== toolPath) throw new ForbiddenError();
}

function authorize(e, raw) {
  const path = e.request.url.path;
  const method = e.request.method;
  if (method === "OPTIONS" || !path.startsWith("/api/") || e.auth?.isSuperuser()) return;
  // 拒绝其它注册、发令牌及长期订阅入口，防止绕开逐请求核验。保留实例管理登录。
  if (path.startsWith("/api/collections/_superusers/") && !raw.startsWith("lweb_")) return;
  // 仅允许加工服务沿用独立登录和原有任务权限。不能用成员令牌替代加工身份。
  if (!raw && path === "/api/collections/processing_workers/auth-with-password" && method === "POST") return;
  if (e.auth && e.auth.collection().name === "processing_workers") {
    if (path.startsWith("/api/lemo/worker/") ||
        /^\/api\/collections\/(upload_jobs|upload_reservations)\/records(\/[^/]+)?$/.test(path) ||
        (method === "GET" && path === "/api/collections/mod_parts/records")) return;
    throw new ForbiddenError();
  }
  const collection = partition(e, false);
  const users = path.startsWith("/api/collections/") && collection === "users";
  if (path.startsWith("/api/batch") || path.startsWith("/api/realtime") || path.startsWith("/api/files/token") ||
      (path.startsWith("/api/collections/") && path.split("/")[4] !== "records") ||
      (users && !["GET","HEAD","PATCH"].includes(method)) ||
      (path.startsWith("/api/lemo/sms/") && path !== "/api/lemo/sms/status") ||
      path.startsWith("/api/lemo/account/") ||
      (path.startsWith(root) && ![root+"web",root+"identity",root+"logout"].includes(path))) throw new ForbiddenError();
  if (!raw && !e.auth) return;
  let readOnly = false;
  try {
    if (e.auth || !raw.startsWith("lweb_") || raw.length > 2048) throw Error();
    const cfg = config(e);
    const jwt = raw.slice(5);
    const { subject } = $security.parseUnverifiedJWT(jwt);
    if (typeof subject !== "string" || !/^[a-zA-Z0-9]{32}$/.test(subject)) throw Error();
    let user = mapping(e.app,cfg,subject,false);
    const claims = $security.parseJWT(jwt, "full/" + user.tokenKey());
    if (claims.aud !== "lemo-full" || claims.subject !== subject) throw Error();
    const token = toString($security.decrypt(claims.proof,key(cfg,user)));
    if (!ticket(token) || claims.toolSid !== $security.sha256(token)) throw Error();
    const signout = path === root+"logout" && method === "POST";
    const reply = call(cfg,"check",signout ? { token,signout:true } : { token,profile:true });
    if (reply.subject !== subject) throw Error();
    readOnly = reply.paused && !signout && !["GET","HEAD"].includes(method) && path !== root+"identity" &&
      !(method === "POST" && path === "/api/collections/reports/records");
    if (!signout && require(__hooks + "/_sharedProfile.js").apply(user,reply.profile)) {
      // 资料有变化才重新加载和保存，不能用验票前的旧对象覆盖本地权限变动。
      e.app.runInTransaction(tx => {
        const fresh = mapping(tx,cfg,subject,false);
        if (fresh.id !== user.id || fresh.tokenKey() !== user.tokenKey()) throw Error();
        if (require(__hooks + "/_sharedProfile.js").apply(fresh,reply.profile)) tx.save(fresh);
        user = fresh;
      });
    }
    eligible(user);
    e.auth = user;
    if (users && method === "PATCH" &&
        Object.keys(e.requestInfo().body).some(k => /password|email|tokenkey|verified/i.test(k))) throw Error();
  } catch { throw new UnauthorizedError("国际版登录已失效"); }
  if (users && method === "PATCH") throw new ForbiddenError("请在原站编辑账号资料");
  if (readOnly) throw new ForbiddenError("社区停写中，仍可浏览和举报");
}

function ownedOwner(app, id) {
  const cfg = config();
  const proof = call(cfg,"check",{reviewOwned:id});
  if (proof.target !== id || proof.paused) throw new ForbiddenError();
  const user = mapping(app,cfg,proof.subject,false);
  eligible(user);
  return user.id;
}

module.exports = { redeem, authorize, reviewAuthor, partition, withKit, ownedOwner };
