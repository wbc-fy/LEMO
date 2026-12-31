/// <reference path="../pb_data/types.d.ts" />
routerUse((e) => {
  const token = e.request.header.get("Authorization").replace(/^Bearer\s+/i, "");
  if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy")
    require(__hooks + "/_sharedAccount.js").authorize(e, token);
  else if (token.startsWith("lweb_")) {
    require(__hooks + "/_webSession.js").authenticate(e, token);
    e.set("lemoDelegated", true);
    if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "cn")
      require(__hooks + "/_sitePermissions.js").partition(e, true);
  }
  e.next();
});

routerAdd("POST", "/api/lemo/international/web", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  const full = $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy";
  return e.json(200, require(__hooks + (full ? "/_sharedAccount.js" : "/_webSession.js")).redeem(e));
}, $apis.bodyLimit(1024));

if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy") {
  routerAdd("POST", "/api/lemo/international/logout", (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    return e.json(200, { ok:true });
  }, $apis.requireAuth("users"), $apis.bodyLimit(1024));
}

// 原站业务服务只需要主体编号，不能把临时网页凭证刷成长期账号令牌。
routerAdd("POST", "/api/lemo/international/identity", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  if (!e.request.header.get("Authorization").replace(/^Bearer\s+/i, "").startsWith("lweb_")) throw new ForbiddenError();
  return e.json(200, { record: { id: e.auth.id } });
}, $apis.requireAuth("users"), $apis.bodyLimit(1024));

routerAdd("POST", "/api/lemo/international/people", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  if (!e.request.header.get("Authorization").replace(/^Bearer\s+/i, "").startsWith("lweb_")) throw new ForbiddenError();
  return e.json(200, require(__hooks + "/_webSession.js").people(e));
}, $apis.requireAuth("users"), $apis.bodyLimit(8192));

// 本人主动查看才返回原库历史。保留双方各自隐藏的语义，禁止批量搬运和代查。
routerAdd("GET", "/api/lemo/international/history", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  if (!e.request.header.get("Authorization").replace(/^Bearer\s+/i, "").startsWith("lweb_")) throw new ForbiddenError();
  const query = e.requestInfo().query || {};
  const before = query.before || "";
  const time = query.time || "";
  if (Boolean(before) !== Boolean(time) || before.length > 32 || time.length > 40) throw new BadRequestError();
  const rows = arrayOf(new DynamicModel({ id: "", senderId: "", recipientId: "", text: "", created: "" }));
  e.app.db().newQuery("SELECT id,senderId,recipientId,text,created FROM private_messages WHERE " +
    "((senderId={:me} AND deletedForSender=0) OR (recipientId={:me} AND deletedForRecipient=0)) " +
    "AND ({:time}='' OR (created,id)<({:time},{:before})) ORDER BY created DESC,id DESC LIMIT 31")
    .bind({ me: e.auth.id, time, before }).all(rows);
  return e.json(200, { items: rows.slice(0,30), hasMore: rows.length > 30 });
}, $apis.requireAuth("users"));

// 共享库的同号外键占位行不参加选择，只有本站明确列入目录的型号可读。
if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy") {
  routerAdd("GET", "/api/lemo/site-kits", e => {
    if (!e.auth || e.auth.collection().name !== "users") throw new UnauthorizedError();
    const query = e.request.url.query();
    const term = (query.get("q") || "").trim();
    const id = query.get("id") || "";
    const page = Number(query.get("page") || "1");
    const detail = query.get("detail") === "1";
    if (term.length > 60 || !Number.isInteger(page) || page < 1 || page > 10000 ||
        (detail && !id) || (id && (!/^[a-z0-9]{15}$/.test(id) || page !== 1 || term))) throw new BadRequestError();
    const search = "name~{:term} || aliases~{:term} || brand~{:term} || productNo~{:term} || englishName~{:term}";
    const visible = require(__hooks + "/_siteCatalog.js").visible;
    const batch = query.get("ids");
    if (batch) {
      const ids = batch.split(",");
      if (id || term || detail || page !== 1 || ids.length > 20 || !ids.every(key => /^[a-z0-9]{15}$/.test(key)))
        throw new BadRequestError();
      const params = {};
      const filter = ids.map((key,i) => { params["k"+i] = key; return "id={:k"+i+"}"; }).join(" || ");
      const items = e.app.findRecordsByFilter("kits",visible+" && ("+filter+")","id",20,0,params)
        .map(row => ({id:row.id,title:row.getString("name")}));
      e.response.header().set("Cache-Control","no-store");
      return e.json(200,{items,more:false});
    }
    const rows = e.app.findRecordsByFilter("kits", visible +
      (id ? " && id={:id}" : term ? " && (" + search + ")" : ""), "name,id", 21, (page-1)*20,
      id ? {id} : term ? {term} : {});
    e.response.header().set("Cache-Control","no-store");
    const summary = r => ({id:r.id,title:r.getString("name")});
    const items = rows.slice(0,20).map(summary);
    if (!detail) return e.json(200, {items, more:rows.length>20});
    if (!rows.length) return e.json(200, {items, related:[], more:false});
    // 只有本次明确可见的资料才能用于推荐，不借同号共享型号补图或补字段。
    const current = items[0];
    for (const field of ["brand","productNo","grade","productType","scale"]) {
      current[field] = rows[0].getString(field);
    }
    const brand = current.brand;
    const type = current.productType;
    const related = brand || type ? e.app.findRecordsByFilter("kits",
      visible + " && id!={:id} && " + (brand ? "brand={:brand}" : "productType={:type}"),
      "name,id", 6, 0, brand ? {id,brand} : {id,type}).map(summary) : [];
    return e.json(200, {items, related, more:false});
  });
}
