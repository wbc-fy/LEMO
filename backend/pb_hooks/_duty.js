// 复用私有巡查流水。服务端计时，自动审核不算人工巡查。
const hour = 3600000,
  dayMs = 24 * hour;
function dayOf(ms) {
  return new Date(ms + 8 * hour).toISOString().slice(0, 10);
}
const outstanding = `SELECT id,at,scope,note,detail FROM lemo_patrol_log
WHERE action IN ('inspect','incident') AND json_extract(detail,'$.caseId') IS NOT NULL
AND json_extract(detail,'$.caseId') NOT IN
(SELECT json_extract(detail,'$.caseId') FROM lemo_patrol_log WHERE action='resolveDuty' AND json_extract(detail,'$.caseId') IS NOT NULL)`;
function summary(app, actor, now, cursor, brief) {
  const day = dayOf(now);
  const start = Date.parse(day + "T00:00:00+08:00");
  const queues = require(__hooks + "/_publicReview.js").queueSql();
  const minor = "category IN ('minorPrivacy','bullying','minorContent','minorContact')";
  const cases = `SELECT *,json_extract(detail,'$.category') category FROM (${outstanding})`;
  const groups = {
    reports: "SELECT strftime('%s',created)*1000 at FROM reports WHERE status='pending'",
    guardian: "SELECT updated at FROM lemo_tickets WHERE status!='closed' AND kind IN ('guardian','bullying','guardianAppeal') UNION ALL SELECT updated at FROM lemo_youth WHERE state='pending'",
    tickets: "SELECT updated at FROM lemo_tickets WHERE status!='closed' AND kind NOT IN ('guardian','bullying','guardianAppeal')",
    privacy: "SELECT updated at FROM lemo_privacy_requests WHERE status IN ('pending','reviewing')",
    waiting: "SELECT updated at FROM lemo_privacy_requests WHERE status='supplement'",
    posts: "SELECT strftime('%s',updated)*1000 at FROM posts WHERE status='pending'",
    parts: "SELECT strftime('%s',updated)*1000 at FROM mod_parts WHERE status='pending'",
    public: "SELECT CAST(substr(stamp,1,13) AS INTEGER) at FROM (" + queues + ")",
    minors: "SELECT at FROM (" + cases + ") WHERE json_extract(detail,'$.drill')=0 AND " + minor,
    risks: "SELECT at FROM (" + cases + ") WHERE json_extract(detail,'$.drill')=0 AND NOT " + minor,
    drills: "SELECT at FROM (" + cases + ") WHERE json_extract(detail,'$.drill')=1",
  };
  const rows = arrayOf(new DynamicModel({ kind: "", total: 0, late: 0 }));
  const sql = Object.keys(groups)
    .map(
      (k) =>
        "SELECT '" +
        k +
        "' kind, count(*) total,count(CASE WHEN at <= " +
        (now - (k === "risks" || k === "minors" || k === "guardian" ? hour : dayMs)) +
        " THEN 1 END) late FROM (" +
        groups[k] +
        ")",
    )
    .join(" UNION ALL ");
  app.db().newQuery(sql).all(rows);
  const checks = new DynamicModel({ n: 0 });
  app
    .db()
    .newQuery(
      "SELECT count(*) n FROM lemo_patrol_log WHERE at>= {:start} AND at< {:end} AND actor={:actor} AND action='inspect' AND json_extract(detail,'$.confirmed')=1",
    )
    .bind({ start, end: start + dayMs, actor })
    .one(checks);
  const pending = arrayOf(new DynamicModel({ id: 0, at: 0, scope: "", note: "", detail: "" }));
  if (!brief)
    app
      .db()
      .newQuery("SELECT * FROM (" + outstanding + ") WHERE id>{:cursor} ORDER BY id LIMIT 11")
      .bind({ cursor: Number.isSafeInteger(cursor) && cursor > 0 ? cursor : 0 })
      .all(pending);
  return {
    day,
    now,
    checks: checks.n,
    groups: rows,
    open: Array.from(pending).slice(0, 10),
    more: pending.length > 10,
  };
}
function field(value, max) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f]|\d{11}|https?:\/\/|[\w.+-]+@[\w.-]+/i.test(value)
  )
    throw new BadRequestError("请填写脱敏摘要，勿附原文、联系方式、证件号或链接");
  return value.trim();
}
function register(tx, b, actor, log, config) {
  if (b.confirmed !== true || b.day !== dayOf(Date.now()))
    throw new BadRequestError("请刷新当日状态并由本人确认");
  const note = field(b.note, 300);
  if (b.action === "resolveDuty") {
    if (typeof b.caseId !== "string" || !/^[A-Za-z0-9]{15}$/.test(b.caseId)) throw new BadRequestError();
    const rows = arrayOf(new DynamicModel({ scope: "", detail: "" }));
    tx.db()
      .newQuery("SELECT scope,detail FROM (" + outstanding + ") WHERE json_extract(detail,'$.caseId')={:id}")
      .bind({ id: b.caseId })
      .all(rows);
    if (!rows.length) throw new ApiError(409, "事项已办结或不存在");
    const { caseId, drill, category } = JSON.parse(rows[0].detail);
    log(tx, actor, b.action, rows[0].scope, note, { caseId, category, drill, confirmed: true });
    return;
  }
  const scope = field(b.scope, 80);
  const info = { confirmed: true, mode: config(tx).mode };
  if (b.action === "inspect") {
    if (
      !Number.isInteger(b.count) ||
      b.count < 0 ||
      b.count > 100000 ||
      !["clear", "risk"].includes(b.outcome) ||
      (!b.count && b.outcome === "risk")
    )
      throw new BadRequestError("请核实检查数量与结论");
    info.count = b.count;
    info.outcome = b.outcome;
  } else if (typeof b.drill !== "boolean") throw new BadRequestError("请选择事件性质");
  if (info.outcome !== "clear") {
    if (
      ![
        "minorPrivacy",
        "bullying",
        "minorContent",
        "minorContact",
        "privacy",
        "content",
        "security",
        "other",
      ].includes(b.category)
    )
      throw new BadRequestError("请选择风险类别");
    info.category = b.category;
    info.drill = b.action === "incident" && b.drill;
    info.caseId = $security.randomString(15);
  }
  log(tx, actor, b.action, scope, note, info);
}
function exportDay(e, b, actor) {
  const start = typeof b.day === "string" ? Date.parse(b.day + "T00:00:00+08:00") : NaN;
  if (!Number.isFinite(start) || dayOf(start) !== b.day || start > Date.now())
    throw new BadRequestError("请选择有效日期");
  require(__hooks + "/_ratecounters.js").enforce(e, [
    {
      bucket: "duty:export:" + actor,
      windowSeconds: 300,
      limitEnv: "LEMO_DUTY_EXPORT_LIMIT",
      fallback: 8,
      message: "导出过于频繁",
    },
  ]);
  const me = e.app.findRecordById("users", actor);
  if (
    !me.getBool("isAdmin") ||
    me.getBool("isBanned") ||
    typeof b.password !== "string" ||
    !b.password ||
    b.password.length > 256 ||
    !me.validatePassword(b.password)
  )
    throw new ForbiddenError("请核对身份和密码");
  const rows = arrayOf(
    new DynamicModel({ id: 0, at: 0, actor: "", action: "", scope: "", note: "", detail: "" }),
  );
  e.app
    .db()
    .newQuery(
      "SELECT id,at,actor,action,scope,note,detail FROM lemo_patrol_log WHERE at>= {:start} AND at< {:end} AND action IN ('inspect','incident','resolveDuty') AND json_extract(detail,'$.confirmed')=1 ORDER BY id LIMIT 1001",
    )
    .bind({ start, end: start + dayMs })
    .all(rows);
  if (rows.length > 1000) throw new BadRequestError("单日记录超过 1000 条，未导出，请联系维护人员");
  return {
    day: b.day,
    timezone: "Asia/Shanghai",
    generatedAt: Date.now(),
    items: Array.from(rows).map((row) => ({
      id: row.id,
      time: new Date(row.at + 8 * hour).toISOString().slice(0, -1) + "+08:00",
      actor: row.actor,
      action: row.action,
      scope: row.scope,
      note: row.note,
      detail: JSON.parse(row.detail),
    })),
  };
}
function handle(e, b, actor, log, config) {
  if (b.accountId !== actor) throw new ForbiddenError("请刷新当前账号");
  if (b.action === "duty") return summary(e.app, actor, Date.now(), b.cursor, b.brief === true);
  if (b.action === "exportDuty") return exportDay(e, b, actor);
  e.app.runInTransaction((tx) => {
    const me = tx.findRecordById("users", actor);
    if (!me.getBool("isAdmin") || me.getBool("isBanned")) throw new ForbiddenError();
    register(tx, b, actor, log, config);
  });
  return { saved: true };
}
function cleanup(app, now) {
  // 未办结风险不清理，结案后再保留完整关联记录 200 天。
  app
    .db()
    .newQuery(
      `DELETE FROM lemo_patrol_log WHERE at < {:cut} AND
 (json_extract(detail,'$.caseId') IS NULL OR json_extract(detail,'$.caseId') IN
 (SELECT json_extract(detail,'$.caseId') FROM lemo_patrol_log WHERE action='resolveDuty' AND at < {:cut}))`,
    )
    .bind({ cut: now - 200 * dayMs })
    .execute();
}
module.exports = { handle, cleanup, dayOf };
