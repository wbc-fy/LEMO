// 只读服务器时钟。配置每次从当前事务读取，跨午夜，起点包含、终点不包含。
function effective(s, now) {
  if (s.mode !== "normal" || !s.night) return s.mode;
  const minute = (Math.floor(now / 60000) + 480) % 1440;
  return (s.start < s.end ? minute >= s.start && minute < s.end : minute >= s.start || minute < s.end)
    ? "night"
    : "normal";
}
function validate(s) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n < 1440;
  if (
    !s ||
    !["normal", "away", "stop"].includes(s.mode) ||
    typeof s.night !== "boolean" ||
    typeof s.media !== "boolean" ||
    !valid(s.start) ||
    !valid(s.end) ||
    s.start === s.end
  )
    throw new BadRequestError("请检查模式和夜间起止时间");
  return { mode: s.mode, night: s.night, start: s.start, end: s.end, media: s.media };
}
function config(app) {
  const rows = arrayOf(new DynamicModel({ revision: 0, settings: "" }));
  app.db().newQuery("SELECT revision,settings FROM lemo_patrol_config WHERE id=1").bind({}).all(rows);
  const settings = rows.length
    ? validate(JSON.parse(rows[0].settings))
    : { mode: "normal", night: false, start: 1380, end: 420, media: false };
  return { settings, revision: rows.length ? rows[0].revision : 0, mode: effective(settings, Date.now()) };
}
function guard(app, kind) {
  const c = config(app);
  if (c.mode === "stop") throw new ForbiddenError("社区紧急停写中，私人保存、举报和申诉仍可用");
  if (kind === "reaction") return;
  if (c.mode !== "normal" || (kind === "media" && c.settings.media))
    throw new ForbiddenError("当前为人工审核时段，此入口暂停公开写入，请稍后再试");
}
// 私人展柜仍可更新。已登上公开展台的藏品只拦新增图片，不拦删除、排序和私人备注。
function stageMedia(app, row) {
  const c = config(app);
  if (c.mode === "normal" && !c.settings.media) return;
  const stage = app.findRecordsByFilter("cabinet_stages", "owner={:owner}", "", 1, 0, {
    owner: row.getString("ownerId"),
  })[0];
  if (stage && stage.getStringSlice("items").includes(row.id))
    throw new ForbiddenError("请先撤下公开展台，再私下添加图片");
}
function content(e, editing, collection) {
  const r = e.record,
    col = collection || e.collection.name;
  if (col !== "posts" && col !== "mod_parts") {
    guard(e.app);
    return;
  }
  const part = col === "mod_parts",
    status = r.getString("status"),
    old = editing ? r.original().getString("status") : "";
  if (["draft", "removed", "hidden"].includes(status)) return;
  if (old === "pending" && status !== "pending") throw new ForbiddenError("请在待审队列中复核");
  const c = config(e.app);
  if (c.mode === "stop") throw new ForbiddenError("社区紧急停写中，请先保留草稿");
  if (status === "pending") return;
  if (
    c.mode !== "normal" ||
    (c.settings.media &&
      (part ||
        r.getString("photo") ||
        r.getUnsavedFiles("photo").length ||
        e.requestInfo().body.hasImages === true))
  ) {
    if (old === "removed" || old === "hidden") throw new ForbiddenError("审核期间暂停直接恢复");
    r.set("status", "pending");
  }
}
function log(tx, actor, action, scope, note, detail) {
  tx.db()
    .newQuery(
      "INSERT INTO lemo_patrol_log(at,actor,action,scope,note,detail) VALUES({:at},{:actor},{:action},{:scope},{:note},{:detail})",
    )
    .bind({ at: Date.now(), actor, action, scope, note, detail: JSON.stringify(detail) })
    .execute();
}
function decide(tx, b, actor, note) {
  if (!["posts", "mod_parts"].includes(b.kind) || typeof b.id !== "string" || !b.updated)
    throw new BadRequestError();
  const r = tx.findRecordById(b.kind, b.id),
    part = b.kind === "mod_parts";
  if (r.getString("status") !== "pending" || r.getString("updated") !== b.updated)
    throw new ApiError(409, "内容有更新，请重新核对");
  const files = r.getStringSlice(part ? "effectPhotos" : "photo");
  const attachment = part && !!(r.getString("glbKey") || r.getString("processedKey"));
  if (b.action === "approve") {
    guard(tx, "reaction");
    if (b.checked !== true || (attachment && b.attachmentChecked !== true))
      throw new BadRequestError("请先完成人工审核");
    const author = tx.findRecordById("users", r.getString("authorId"));
    if (
      author.getBool("isBanned") &&
      (!author.getString("bannedUntil") ||
        author.getString("bannedUntil") >= new Date().toISOString().replace("T", " "))
    )
      throw new ForbiddenError("作者已封禁");
    const words = require(__hooks + "/_wordFilter.js");
    if (part) words.checkPart({ app: tx, record: r });
    else if (words.match(tx, [r.getString("title"), r.getString("excerpt"), r.getString("tags")]))
      throw new BadRequestError("请退回修改违规内容");
    r.set("status", "published");
  } else {
    r.set("status", "draft");
    if (!part) r.set("modNote", note);
  }
  if (part) r.set("rev", r.getInt("rev") + 1);
  tx.save(r);
  log(tx, actor, b.action, b.kind + "/" + r.id, note, {
    version: b.updated,
    images: files.length,
    attachment,
  });
}
function manage(e) {
  if (!e.auth.getBool("isAdmin") || e.auth.getBool("isBanned")) throw new ForbiddenError();
  const b = e.requestInfo().body,
    actor = e.auth.id;
  if (b.action) {
    const note = typeof b.note === "string" ? b.note.trim() : "";
    if (!note || note.length > 300) throw new BadRequestError("请填写 1～300 字说明");
    e.app.runInTransaction((tx) => {
      const admin = tx.findRecordById("users", actor);
      if (!admin.getBool("isAdmin") || admin.getBool("isBanned")) throw new ForbiddenError();
      const c = config(tx);
      if (b.action === "configure") {
        const settings = validate(b.settings);
        if (c.revision !== b.revision) throw new ApiError(409, "设置已变化，请刷新");
        if ((settings.mode === "stop" || c.settings.mode === "stop") && b.confirmed !== true)
          throw new BadRequestError("请确认紧急停写状态变更");
        const res = tx
          .db()
          .newQuery(
            "INSERT INTO lemo_patrol_config(id,revision,settings) VALUES(1,1,{:settings}) ON CONFLICT(id) DO UPDATE SET revision=revision+1,settings=excluded.settings WHERE revision={:revision}",
          )
          .bind({ settings: JSON.stringify(settings), revision: c.revision })
          .execute();
        if (!res.rowsAffected()) throw new ApiError(409, "设置已变化");
        log(tx, actor, b.action, "社区", note, { before: c.settings, after: settings });
      } else if (b.action === "inspect") {
        if (
          typeof b.scope !== "string" ||
          !b.scope.trim() ||
          b.scope.length > 80 ||
          !Number.isInteger(b.count) ||
          b.count < 0 ||
          b.count > 100000
        )
          throw new BadRequestError("请填写巡查范围与数量");
        log(tx, actor, b.action, b.scope.trim(), note, { count: b.count, mode: c.mode });
      } else if (["approve", "return"].includes(b.action)) decide(tx, b, actor, note);
      else throw new BadRequestError();
    });
  }
  const items = arrayOf(
    new DynamicModel({ id: 0, at: 0, actor: "", action: "", scope: "", note: "", detail: "" }),
  );
  e.app
    .db()
    .newQuery("SELECT * FROM lemo_patrol_log WHERE id<{:cursor} ORDER BY id DESC LIMIT 11")
    .bind({ cursor: Number.isSafeInteger(b.cursor) && b.cursor > 0 ? b.cursor : Number.MAX_SAFE_INTEGER })
    .all(items);
  return Object.assign(config(e.app), { items: Array.from(items).slice(0, 10), more: items.length > 10 });
}
module.exports = { guard, content, manage, effective, stageMedia };
