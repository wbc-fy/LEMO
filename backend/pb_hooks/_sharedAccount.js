// 双站请求入口。身份映射与资格核对由 _sharedIdentity 统一负责。
function redeem(e) {
  const { config, call, ticket, mapping, eligible, key } = require(__hooks + "/_sharedIdentity.js");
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
  if (e.collection.name === "comments" && id.startsWith("kit:")) {
    require(__hooks + "/_siteCatalog.js").check(e.app,id);
    return e.next();
  }
  const { config } = require(__hooks + "/_sharedIdentity.js");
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
function authorize(e, raw) {
  const { root, config, call, ticket, mapping, eligible, key } = require(__hooks + "/_sharedIdentity.js");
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
  if (path === root+"legacy-owner" && method === "POST" && !raw && !e.auth && !e.request.header.get("Origin")) return;
  const localKits = /^[/]api[/]collections[/]kits[/]records([/][a-z0-9]{15})?$/.test(path);
  const siteFile = /^[/]api[/]files[/]kits[/]([a-z0-9]{15})[/][\w.-]+$/.exec(path);
  const kitImage = siteFile && method === "GET" && e.request.url.query().get("siteCatalog") === "1";
  if ((localKits || kitImage) && (!raw || (e.request.url.query().get("siteCatalog") !== "1" && e.request.url.query().get("siteDirectory") !== "1"))) throw new ForbiddenError();
  const prices = method === "GET" && ["/api/collections/kit_prices/records","/api/lemo/kit-market","/api/lemo/kit-dealers"].includes(path);
  const quote = method === "POST" && path === "/api/collections/kit_quote_reviews/records";
  if ((prices || quote) && (!raw || e.request.url.query().get("siteCatalog") !== "1" || e.request.url.query().get("expand")))
    throw new ForbiddenError();
  const tagDesk = method === "GET" && /^\/api\/collections\/kit_tag_(proposals|audits)\/records$/.test(path);
  const tagApi = path === "/api/lemo/kit-tags" && method === "POST";
  if ((tagDesk || tagApi) && (!raw || e.request.url.query().get("siteCatalog") !== "1" || e.request.url.query().get("expand")))
    throw new ForbiddenError();
  const collection = tagDesk || tagApi ? "kit_tags" : localKits || kitImage ? "kits" : prices ? "kit_prices" : quote ? "kit_quote_reviews" :
    require(__hooks + "/_sitePermissions.js").partition(e, false);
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
    const verification = {token, profile:true};
    if (method === "POST" && ["/api/lemo/privacy/review","/api/lemo/privacy","/api/lemo/patrol"].includes(path)) {
      const body = e.requestInfo().body;
      const purpose = path === "/api/lemo/patrol" ? body.action : "privacy";
      if (body.accountId === user.id && ["privacy","attest","exportDuty"].includes(purpose) && ticket(body.confirmation)) {
        verification.purpose = purpose;
        verification.confirmation = body.confirmation;
      }
    }
    const reply = call(cfg,"check",signout ? { token,signout:true } : verification);
    if (reply.confirmed === true && verification.purpose) e.set("lemoConfirmed",verification.purpose);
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
  if (tagDesk) {
    if (!e.auth.getBool("isAdmin")) throw new ForbiddenError();
    const query = e.request.url.query();
    const filter = query.get("filter");
    query.set("filter", (filter ? "(" + filter + ") && " : "") + "kit.siteCatalog=true && kit.siteRetired=false");
    e.request.url.rawQuery = query.encode();
    e.response.header().set("Cache-Control","private, no-store");
  }
  if (prices) {
    const query = e.request.url.query();
    if (path === "/api/collections/kit_prices/records") {
      const filter = query.get("filter");
      query.set("filter", (filter ? "(" + filter + ") && " : "") + "kit.siteCatalog=true && kit.siteRetired=false");
      e.request.url.rawQuery = query.encode();
    } else require(__hooks + "/_siteCatalog.js").check(e.app, "kit:" + query.get("kit"));
    e.response.header().set("Cache-Control","private, no-store");
  }
  if (kitImage) {
    const row = e.app.findRecordById("kits", siteFile[1]);
    if (!row.getBool("siteCatalog") || (row.getBool("siteRetired") && !e.auth.getBool("isAdmin"))) throw new NotFoundError();
    // 原 PB 下载钩子仍复核版权冻结，禁止浏览器和代理复用旧会话的文件。
    e.response.header().set("Cache-Control","private, no-store");
  }
  if (localKits) require(__hooks + "/_siteCatalog.js").admin(e);
  if (readOnly) throw new ForbiddenError("社区停写中，仍可浏览和举报");
}

function ownedOwner(app, id) {
  const { config, call, mapping, eligible } = require(__hooks + "/_sharedIdentity.js");
  const cfg = config();
  const proof = call(cfg,"check",{reviewOwned:id});
  if (proof.target !== id || proof.paused) throw new ForbiddenError();
  const user = mapping(app,cfg,proof.subject,false);
  eligible(user);
  return user.id;
}

function reviewAuthor(app, user) {
  return require(__hooks + "/_sharedIdentity.js").reviewAuthor(app, user);
}

module.exports = { redeem, authorize, reviewAuthor, withKit, ownedOwner };
