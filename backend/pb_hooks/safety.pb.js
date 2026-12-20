/// <reference path="../pb_data/types.d.ts" />
// 封禁或未登录也能申诉。回执码只在首次提交返回，不放入地址栏。
routerAdd("POST", "/api/lemo/safety", (e) => {
  const body = e.requestInfo().body || {};
  e.response.header().set("Cache-Control", "no-store");
  const rate = require(__hooks + "/_ratecounters.js");
  const ip = $security.sha256(e.realIP());
  const query = typeof body.ticket === "string";
  rate.enforce(e, [{ bucket: (query ? "appeal-read:" : "appeal:") + ip, windowSeconds: 3600,
    limitEnv: query ? "LEMO_TICKET_READ" : "LEMO_TICKET_WRITE", fallback: query ? 60 : 5, message: "请求频繁，请稍后重试" }]);
  if (query) {
    const rows = arrayOf(new DynamicModel({ reply: "" }));
    e.app.db().newQuery("SELECT reply FROM lemo_tickets WHERE proof={:proof}")
      .bind({ proof: $security.sha256(body.ticket.trim()) }).all(rows);
    if (!rows.length) throw new BadRequestError("请核对回执码");
    return e.json(200, { reply: rows[0].reply || "已受理，等待处理" });
  }
  if (typeof body.detail !== "string" || body.detail.trim().length < 8 || body.detail.length > 800)
    throw new BadRequestError("请填写 8 至 800 字的问题说明");
  const ticket = $security.randomString(32);
  e.app.db().newQuery("INSERT INTO lemo_tickets(id,proof,detail,created) VALUES({:id},{:proof},{:detail},{:now})")
    .bind({ id: $security.randomString(15), proof: $security.sha256(ticket), detail: body.detail.trim(), now: Date.now() }).execute();
  return e.json(200, { ticket });
}, $apis.bodyLimit(8192));

routerAdd("POST", "/api/lemo/safety/review", (e) => {
  if (!e.auth.getBool("isAdmin")) throw new ForbiddenError();
  e.response.header().set("Cache-Control", "no-store");
  const body = e.requestInfo().body || {};
  if (body.id) {
    if (typeof body.reply !== "string" || !body.reply.trim() || body.reply.length > 500)
      throw new BadRequestError("请填写处理结果");
    const result = e.app.db().newQuery("UPDATE lemo_tickets SET reply={:reply},reviewer={:reviewer},resolved={:now} WHERE id={:id} AND resolved=0")
      .bind({ id: body.id, reply: body.reply.trim(), reviewer: e.auth.id, now: Date.now() }).execute();
    if (!result.rowsAffected()) throw new ApiError(409, "记录已处理，请刷新");
  }
  const items = arrayOf(new DynamicModel({ id: "", detail: "", created: 0 }));
  e.app.db().newQuery("SELECT id,detail,created FROM lemo_tickets WHERE resolved=0 ORDER BY created LIMIT 20").all(items);
  return e.json(200, { items });
}, $apis.requireAuth("users"), $apis.bodyLimit(4096));

// 结案记录留存 185 天。未结案不自动删除。
cronAdd("lemo_safety_cleanup", "19 3 * * *", () => {
  $app.db().newQuery("DELETE FROM lemo_tickets WHERE resolved>0 AND resolved<{:before}")
    .bind({ before: Date.now() - 185 * 86400000 }).execute();
  $app.db().newQuery("DELETE FROM lemo_sms WHERE expires<={:now}").bind({ now: Date.now() }).execute();
});
