/// <reference path="../pb_data/types.d.ts" />
routerUse((e) => {
  const token = e.request.header.get("Authorization").replace(/^Bearer\s+/i, "");
  if (require(__hooks + "/_edition.js").pairedSite())
    require(__hooks + "/_sharedAccount.js").authorize(e, token);
  else if (token.startsWith("lweb_")) {
    require(__hooks + "/_webSession.js").authenticate(e, token);
    e.set("lemoDelegated", true);
    if (require(__hooks + "/_edition.js").toolsOnly())
      require(__hooks + "/_sitePermissions.js").partition(e, true);
  }
  e.next();
});

routerAdd("POST", "/api/lemo/international/web", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  const full = require(__hooks + "/_edition.js").pairedSite();
  return e.json(200, require(__hooks + (full ? "/_sharedAccount.js" : "/_webSession.js")).redeem(e));
}, $apis.bodyLimit(1024));

if (require(__hooks + "/_edition.js").pairedSite()) {
  // 仅用已授权的一次性票核对既有站点映射，不建号、不复制资料、不下发网页会话。
  routerAdd("POST", "/api/lemo/international/legacy-owner", e => {
    e.response.header().set("Cache-Control", "private, no-store");
    const { config, ticket, mapping, eligible, call } = require(__hooks + "/_sharedIdentity.js");
    const body = e.requestInfo().body;
    if (e.auth || e.request.header.get("Origin") || Object.keys(body).length !== 1 || !ticket(body.code))
      throw new ForbiddenError();
    const cfg = config(e);
    const { subject, token } = call(cfg, "exchange", { code:body.code });
    if (!ticket(token)) throw new ForbiddenError();
    const proof = call(cfg, "check", { token, signout:true });
    if (proof.subject !== subject) throw new ForbiddenError();
    const user = mapping(e.app, cfg, subject, null);
    eligible(user);
    return e.json(200, { site:user.id });
  }, $apis.bodyLimit(1024));

  routerAdd("POST", "/api/lemo/international/logout", (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    return e.json(200, { ok:true });
  }, $apis.requireAuth("users"), $apis.bodyLimit(1024));
}

// 原站业务服务只需要主体编号，不能把临时网页凭证刷成长期账号令牌。
routerAdd("POST", "/api/lemo/international/identity", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  if (!e.request.header.get("Authorization").replace(/^Bearer\s+/i, "").startsWith("lweb_")) throw new ForbiddenError();
  if ("purpose" in e.requestInfo().body)
    return e.json(200, require(__hooks + "/_confirmation.js").issue(e));
  return e.json(200, { record: { id: e.auth.id } });
}, $apis.requireAuth("users"), $apis.bodyLimit(1024));

// 共享库的同号外键占位行不参加选择，只有本站明确列入目录的型号可读。
if (require(__hooks + "/_edition.js").pairedSite()) {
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
    const summary = row => {
      const item = {id:row.id,title:row.getString("name")};
      for (const field of ["brand","productNo","grade","productType","aliases","sourceUrl","scale","releaseDate","englishName","machineCode","version","jan","extraBarcodes"]) {
        const value = row.getString(field);
        if (value) item[field] = value;
      }
      return item;
    };
    const batch = query.get("ids");
    if (query.get("catalog") === "1") {
      if (id || detail || term || batch) throw new BadRequestError();
      // 在同一个读事务内检查可见集合和分页。只回传摘要版本，命中仍须通过上面的会话检查。
      const previous = query.get("revision") || "";
      if (previous && !/^[a-f0-9]{64}$/.test(previous)) throw new BadRequestError();
      let result;
      e.app.runInTransaction(tx => {
        const state = new DynamicModel({ stamp:"" });
        tx.db().newQuery("SELECT COALESCE(group_concat(id || ':' || updated, '|'), '') AS stamp FROM " +
          "(SELECT id,updated FROM kits WHERE siteCatalog=1 AND siteRetired=0 ORDER BY id)").one(state);
        const held = new Set();
        if (query.get("covers") === "1") {
          const holds = arrayOf(new DynamicModel({target:""}));
          tx.db().newQuery("SELECT DISTINCT target FROM lemo_claims WHERE kind='kits' AND hold!='' ORDER BY target").all(holds);
          for (const row of holds) held.add(row.target);
          state.stamp += (query.get("views") === "1" ? "|views:" : "|covers:") + Array.from(held).join(",");
        }
        const includeTags = query.get("tags") === "1";
        if (includeTags) {
          const tags = new DynamicModel({ stamp:"" });
          tx.db().newQuery("SELECT COALESCE(group_concat(head,'|'),'') AS stamp FROM " +
            "(SELECT d.head FROM kit_tag_decisions d JOIN kits k ON d.kit=k.id WHERE k.siteCatalog=1 AND k.siteRetired=0 ORDER BY d.id)").one(tags);
          state.stamp += "|tags:" + tags.stamp;
        }
        const revision = $security.sha256(state.stamp);
        if (page === 1 && previous === revision) {
          result = {items:[],more:false,unchanged:true,revision};
          return;
        }
        const rows = tx.findRecordsByFilter("kits", visible, "name,id", 201, (page-1)*200);
        const lookup = includeTags && require(__hooks + "/_kitTagEdition.js").forRows(tx,rows.slice(0,200));
        result = {items:rows.slice(0,200).map(row => {
          const item = summary(row);
          if (lookup) item.review = lookup(row);
          if (query.get("covers") === "1" && !held.has(row.id)) {
            // 图搜按档案归并同款视角；普通列表只取首张。两者同样受在架范围和版权暂停限制。
            const photos = row.getStringSlice("photo");
            if (photos.length) item.photo = photos.slice(0,query.get("views") === "1" ? 9 : 1);
          }
          return item;
        }), more:rows.length>200,revision};
      });
      e.response.header().set("Cache-Control","no-store");
      return e.json(200, result);
    }
    if (batch) {
      const ids = batch.split(",");
      if (id || term || detail || page !== 1 || ids.length > 20 || !ids.every(key => /^[a-z0-9]{15}$/.test(key)))
        throw new BadRequestError();
      const params = {};
      const filter = ids.map((key,i) => { params["k"+i] = key; return "id={:k"+i+"}"; }).join(" || ");
      const items = e.app.findRecordsByFilter("kits",visible+" && ("+filter+")","id",20,0,params)
        .map(row => {
          const item = summary(row);
          if (query.get("covers") === "1" && !require(__hooks + "/_copyright.js").kitHeld(e.app, row.id)) {
            const first = row.getStringSlice("photo")[0];
            if (first) item.photo = [first];
          }
          return item;
        });
      e.response.header().set("Cache-Control","no-store");
      return e.json(200,{items,more:false});
    }
    const rows = e.app.findRecordsByFilter("kits", visible +
      (id ? " && id={:id}" : term ? " && (" + search + ")" : ""), "name,id", 21, (page-1)*20,
      id ? {id} : term ? {term} : {});
    e.response.header().set("Cache-Control","no-store");
    const link = r => ({id:r.id,title:r.getString("name")});
    const items = rows.slice(0,20).map(link);
    if (!detail) return e.json(200, {items, more:rows.length>20});
    if (!rows.length) return e.json(200, {items, related:[], more:false});
    // 只有本次明确可见的资料才能用于推荐，不借同号共享型号补图或补字段。
    const current = items[0] = summary(rows[0]);
    if (query.get("tags") === "1")
      current.review = require(__hooks + "/_kitTagEdition.js").forRows(e.app, rows)(rows[0]);
    for (const field of ["intro","photoCredit","photoSourceUrl","releaseDate","manualUrl","englishName","version","priceJpy","extraBarcodes","janUrl","pddGoodsId"])
      current[field] = rows[0].getString(field);
    if (!require(__hooks + "/_copyright.js").kitHeld(e.app, current.id))
      current.photo = rows[0].getStringSlice("photo");
    const brand = current.brand;
    const type = current.productType;
    const related = brand || type ? e.app.findRecordsByFilter("kits",
      visible + " && id!={:id} && " + (brand ? "brand={:brand}" : "productType={:type}"),
      "name,id", 6, 0, brand ? {id,brand} : {id,type}).map(link) : [];
    return e.json(200, {items, related, more:false});
  });
}
