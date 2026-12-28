function field(v, min, max) {
  if (typeof v !== "string" || v.trim().length < min || v.length > max)
    throw new BadRequestError("请检查版权资料及长度");
  return v.trim();
}
function guard(e, editing, part) {
  const r = e.record,
    old = editing ? r.original() : null;
  r.set("rightsStamp", old ? old.getString("rightsStamp") : "");
  if (part) {
    r.set("usageGrant", old ? old.getString("usageGrant") : "");
    r.set("rightsPaused", !!old && old.getBool("rightsPaused"));
    if (old && old.getBool("rightsPaused")) throw new ForbiddenError("版权复核期间请先提交申辩");
  }
  if (!part && r.getString("board") !== "广场") {
    if (old && old.getString("board") === "广场") r.set("rightsStamp", "");
    return;
  }
  require(__hooks + "/_rightsCases.js").guard(e, old, part);
  const status = r.getString("status"),
    license = part ? r.getString("license") : "online";
  const changed =
    !old ||
    old.getString("status") === "draft" ||
    (part
      ? ["license", "glbKey"].some((k) => old.getString(k) !== r.getString(k))
      : ["board", "title", "excerpt"].some((k) => old.getString(k) !== r.getString(k)));
  const raw = e.requestInfo().body?.rightsPayload;
  if (
    !raw &&
    (!changed || ["draft", "hidden", "removed"].includes(status) || $os.getenv("LEMO_COPYRIGHT_REQUIRED") !== "1")
  )
    return;
  if (!e.auth || e.auth.id !== r.getString("authorId")) throw new ForbiddenError("需作者本人确认授权");
  let d;
  try {
    d = JSON.parse(raw);
  } catch {}
  if (
    !d ||
    (part && r.getString("glbKey") && d.origin === "photo") ||
    d.version !== 1 ||
    d.agree !== true ||
    !["own", "photo", "adapt", "permission", "open"].includes(d.origin) ||
    !(license === "online" ? d.grant === "view" : ["print", "remix"].includes(d.grant))
  )
    throw new BadRequestError("请在编辑页确认作品来源及授权范围");
  const source = field(d.source, ["own", "photo"].includes(d.origin) ? 0 : 5, 500);
  r.set(
    "rightsStamp",
    JSON.stringify({
      version: 1,
      agree: true,
      actor: e.auth.id,
      time: Date.now(),
      origin: d.origin,
      source,
      license,
      grant: d.grant,
      key: part ? r.getString("glbKey") : "",
      digest: $security.sha256(r.getString("title") + "\n" + r.getString(part ? "intro" : "excerpt")),
    }),
  );
  if (part) r.set("usageGrant", d.grant);
}

function target(app, b) {
  const id = field(b.target, 1, 150),
    k = b.kind;
  let r;
  if (k === "kits") {
    const kit = app.findRecordsByFilter(k, "id={:id}", "", 1, 0, { id })[0];
    if (!kit) throw new BadRequestError("请检查模型编号");
    return kit;
  }
  if (k === "mod_parts") r = app.findRecordById(k, id);
  else if (k === "posts") r = app.findFirstRecordByFilter(k, "legacyId={:id} && board='广场'", { id });
  else if (k === "owned_models")
    r = app.findFirstRecordByFilter(k, "legacyId={:id} && ownerId={:user}", { id, user: field(b.owner, 1, 30) });
  if (
    !r ||
    (k === "owned_models"
      ? !r.getBool("isPublic") || r.getString("reviewKey")
      : r.getString("status") !== "published")
  )
    throw new BadRequestError("请检查公开作品编号");
  return r;
}
function snapshot(r, app, kind) {
  if (kind === "kits") return JSON.stringify({
    title: r.getString("name"), brand: r.getString("brand"), version: r.getString("version"),
    productNo: r.getString("productNo"), source: r.getString("sourceUrl"), photos: r.getStringSlice("photo"),
    credit: r.getString("photoCredit"), page: r.getString("photoSourceUrl"), updated: r.getString("updated"),
  });
  return JSON.stringify({
    title: r.getString("title") || r.getString("modelName"),
    legacy: r.getString("legacyId"),
    description: kind === "posts" ? r.getString("excerpt") : kind === "mod_parts" ? r.getString("intro") : "",
    photos: r.getStringSlice(kind === "mod_parts" ? "effectPhotos" : "photo"),
    fingerprint:
      kind === "mod_parts" ? require(__hooks + "/_rightsCases.js").file(app, r.id, r.getString("glbKey")) : null,
    key: r.getString("glbKey"),
    processed: r.getString("processedKey"),
    updated: r.getString("updated"),
    license: r.getString("license"),
    grant: r.getString("usageGrant"),
    stamp: r.getString("rightsStamp"),
  });
}
function submit(e, b) {
  if (b.agree !== true) throw new BadRequestError("请确认通知真实准确");
  const ticket = $security.randomString(40),
    id = $security.randomString(18);
  const r = target(e.app, b);
  e.app
    .db()
    .newQuery(
      `INSERT INTO lemo_claims(id,proof,kind,target,owner,identity,contact,work,evidence,snapshot,created,updated)
    VALUES({:id},{:proof},{:kind},{:target},{:owner},{:identity},{:contact},{:work},{:evidence},{:snapshot},{:now},{:now})`,
    )
    .bind({
      id,
      proof: $security.sha256(ticket),
      kind: b.kind,
      target: r.id,
      owner: b.kind === "kits" ? "" : r.getString(b.kind === "owned_models" ? "ownerId" : "authorId"),
      identity: field(b.identity, 2, 100),
      contact: field(b.contact, 5, 150),
      work: field(b.work, 5, 500),
      evidence: field(b.evidence, 8, 1200),
      snapshot: snapshot(r, e.app, b.kind),
      now: Date.now(),
    })
    .execute();
  return { ticket, id };
}
function cases(app, where, args, admin) {
  const model = {
    id: "",
    kind: "",
    target: "",
    revision: 0,
    state: "",
    due: 0,
    verdict: "",
    hold: "",
    reply: "",
    updated: 0,
  };
  if (admin)
    Object.assign(model, {
      identity: "",
      contact: "",
      owner: "",
      work: "",
      evidence: "",
      counter: "",
      snapshot: "",
      created: 0,
    });
  const rows = arrayOf(new DynamicModel(model));
  app
    .db()
    .newQuery(
      "SELECT " +
        Object.keys(model).join(",") +
        " FROM lemo_claims WHERE " +
        where +
        " ORDER BY updated DESC,id LIMIT 31 OFFSET {:offset}",
    )
    .bind(args)
    .all(rows);
  return rows;
}
function change(e, b, user, admin) {
  if (typeof b.action !== "string") throw new BadRequestError("请选择操作");
  const counter = b.action === "counter",
    provide = b.action === "provide",
    supplement = b.action === "supplement";
  const inbound = counter || provide || supplement;
  if (!provide && (!user || (!inbound && !admin))) throw new ForbiddenError();
  const action = b.action;
  const state = {
    notify: "已转交作者",
    request: "待补充材料",
    supplement: "作者已补证",
    provide: "投诉人已补证",
    uphold: "维持限制并结案",
    adjust: "已调整处罚并结案",
    pause: "已停发文件",
    hide: "已暂停展示",
    restore: "已解除限制",
    close: "已结案",
    counter: "待复核",
  }[action];
  if (typeof state !== "string") throw new BadRequestError("操作无效");
  e.app.runInTransaction((tx) => {
    const c = provide
      ? cases(tx, "proof={:proof}", { proof: $security.sha256(field(b.ticket, 40, 40)), offset: 0 }, true)[0]
      : cases(tx, "id={:id}", { id: field(b.id, 18, 18), offset: 0 }, true)[0];
    if (!c || c.revision !== b.revision) throw new ApiError(409, "请刷新记录");
    // 型号没有投稿作者。处置只针对这条档案的图片，不牵连收藏者或管理员。
    const kit = c.kind === "kits";
    if (kit && !["provide", "request", "hide", "restore", "close", "uphold"].includes(action))
      throw new BadRequestError("模型图片不支持此操作");
    if (kit && action === "uphold" && (!c.hold || (c.verdict === "upheld" && !c.due) || b.confirm !== true))
      throw new BadRequestError("请先暂停图片展示");
    if (kit && action === "hide") {
      if (kitHeld(tx, c.target)) throw new ApiError(409, "该型号图片已由其他案件暂停，请合并复核");
      const current = tx.findRecordById("kits", c.target);
      if (snapshot(current, tx, "kits") !== c.snapshot) throw new ApiError(409, "档案已变更，请核对并重新提交通知");
    }
    if (counter && (user !== c.owner || !c.reply || c.counter || b.agree !== true)) throw new ForbiddenError();
    if (inbound && b.agree !== true) throw new BadRequestError("请确认材料真实");
    if (supplement && (user !== c.owner || !c.reply || !c.counter)) throw new ForbiddenError();
    const note = field(b.note, 5, 1200),
      reply = inbound ? c.reply : field(b.reply, 5, 500);
    const restore = action === "restore",
      part = c.kind === "mod_parts",
      owned = c.kind === "owned_models";
    if (
      (restore && !c.hold) ||
      (action === "pause" && (!part || c.hold)) ||
      (action === "hide" && c.hold === "hide") ||
      (action === "close" && c.hold)
    )
      throw new BadRequestError("当前状态不允许此操作");
    const hold = restore ? "" : action === "pause" || action === "hide" ? action : c.hold;
    const data = {
      id: c.id,
      rev: c.revision,
      state,
      hold,
      reply,
      actor: provide ? "回执持有人" : user,
      action,
      note: !kit && ["adjust", "uphold"].includes(action) ? note + "（处置：" + b.penalty + "）" : note,
      now: Date.now(),
      counter: counter ? note : c.counter,
    };
    const result = tx
      .db()
      .newQuery(
        `UPDATE lemo_claims SET revision=revision+1,state={:state},hold={:hold},reply={:reply},
      counter={:counter},updated={:now} WHERE id={:id} AND revision={:rev}`,
      )
      .bind(data)
      .execute();
    if (!result.rowsAffected()) throw new ApiError(409, "请刷新记录");
    if (!kit && hold !== c.hold) {
      const r = tx.findRecordById(c.kind, c.target);
      if (
        r.getString(owned ? "ownerId" : "authorId") !== c.owner ||
        (c.kind === "posts" && r.getString("board") !== "广场")
      )
        throw new BadRequestError("目标已变更");
      if (part) {
        if (!restore && !c.hold && r.getString("status") !== "published")
          throw new BadRequestError("作品已不可见");
        r.set("rightsPaused", !!hold);
        r.set("rev", r.getInt("rev") + 1);
      }
      if (action === "hide" || (restore && c.hold === "hide")) {
        if (owned) {
          if (!restore && (!r.getBool("isPublic") || r.getString("reviewKey")))
            throw new BadRequestError("展品已不可见");
          // 解限后由用户自行选择是否重新公开，避免替用户更改隐私。
          r.set("isPublic", false);
        } else {
          if (!restore && r.getString("status") !== "published") throw new BadRequestError("作品已不可见");
          r.set("status", restore ? "pending" : part ? "hidden" : "removed");
          r.set("aiTicket", "");
        }
      }
      tx.save(r);
    }
    require(__hooks + "/_rightsCases.js").caseUpdate(tx, c, b, user);
    tx.db()
      .newQuery(`INSERT INTO lemo_claim_log VALUES({:id},{:rev}+1,{:actor},{:action},{:note},{:reply},{:now})`)
      .bind(data)
      .execute();
  });
  return { ok: true };
}
function handle(e) {
  const b = e.requestInfo().body || {},
    user = e.auth && e.auth.collection().name === "users" ? e.auth.id : "";
  const admin = user && e.auth.getBool("isAdmin") && !e.auth.getBool("isBanned");
  if (!admin) {
    const write = ["submit", "counter", "provide", "supplement"].includes(b.action);
    require(__hooks + "/_ratecounters.js").enforce(e, [
      {
        bucket: "rights:" + write + ":" + $security.sha256(e.realIP()),
        windowSeconds: 3600,
        limitEnv: write ? "LEMO_TICKET_WRITE" : "LEMO_TICKET_READ",
        fallback: write ? 5 : 90,
        message: "请求频繁，请稍后重试",
      },
    ]);
  }
  if (["inbox", "seen", "files", "flag", "clear", "export"].includes(b.action))
    return require(__hooks + "/_rightsCases.js").desk(e, b, user, admin);
  if (b.action === "submit") return submit(e, b);
  if (b.action === "lookup") {
    const result = {
      items: cases(
        e.app,
        "proof={:proof}",
        { proof: $security.sha256(field(b.ticket, 40, 40)), offset: 0 },
        false,
      ),
    };
    result.timeline = timeline(e.app, result.items);
    return result;
  }
  if (b.action === "list") {
    if (!user) throw new ForbiddenError();
    const offset = Number.isInteger(b.offset) && b.offset > 0 ? b.offset : 0;
    if (b.admin === true) {
      if (!admin) throw new ForbiddenError();
      const items = cases(e.app, b.pending === true ? "due>0" : "1=1", { offset }, true);
      const events = arrayOf(new DynamicModel({ id: "", actor: "", action: "", note: "", reply: "", created: 0 }));
      e.app
        .db()
        .newQuery(
          `SELECT id,actor,action,note,reply,created FROM lemo_claim_log
        WHERE id IN (SELECT id FROM lemo_claims WHERE ${b.pending === true ? "due>0" : "1=1"} ORDER BY updated DESC,id LIMIT 30 OFFSET {:offset})
        ORDER BY created DESC LIMIT 300`,
        )
        .bind({ offset })
        .all(events);
      const owners = {};
      for (const item of items) if (item.owner) owners[item.id] = require(__hooks + "/_rightsCases.js").history(e.app, item.owner);
      return { items, events, owners };
    }
    const items = cases(e.app, "owner={:user} AND reply!=''", { user, offset }, false);
    const counterIds = rowsWithCounter(e.app, user);
    return { items, timeline: timeline(e.app, items), counterIds };
  }
  return change(e, b, user, admin);
}
function rowsWithCounter(app, user) {
  const list = require(__hooks + "/_rightsCases.js").rows(
    app,
    "SELECT id FROM lemo_claims WHERE owner={:user} AND counter!=''",
    { user },
    { id: "" },
  );
  return list.map((r) => r.id);
}
function timeline(app, items) {
  const out = [];
  for (const item of items) {
    const events = require(__hooks + "/_rightsCases.js").rows(
      app,
      "SELECT id,action,reply,created FROM lemo_claim_log WHERE id={:id} ORDER BY revision DESC LIMIT 30",
      { id: item.id },
      { id: "", action: "", reply: "", created: 0 },
    );
    for (const ev of events) out.push(ev);
  }
  return out;
}
function kitHeld(app, id) {
  const rows = arrayOf(new DynamicModel({ target: "" }));
  app.db().newQuery("SELECT target FROM lemo_claims WHERE kind='kits' AND target={:id} AND hold!=''")
    .bind({ id }).all(rows);
  return rows.length > 0;
}
module.exports = { handle, guard, kitHeld };
