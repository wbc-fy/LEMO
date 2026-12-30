/// <reference path="../pb_data/types.d.ts" />
routerUse((e) => {
  const token = e.request.header.get("Authorization").replace(/^Bearer\s+/i, "");
  if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy")
    require(__hooks + "/_sharedAccount.js").authorize(e, token);
  else if (token.startsWith("lweb_")) {
    require(__hooks + "/_webSession.js").authenticate(e, token);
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
