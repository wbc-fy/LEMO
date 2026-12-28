// 私表只由受控路由访问。站内提醒不进入评论或私信。
const DAY = 86400000;
function rows(app, query, args, model) {
  const out = arrayOf(new DynamicModel(model));
  app.db().newQuery(query).bind(args).all(out);
  return out;
}
function run(app, query, args) {
  return app.db().newQuery(query).bind(args).execute();
}
function notice(app, recipient, id, message) {
  if (!recipient) return;
  run(
    app,
    "INSERT INTO lemo_rights_notices(recipient,caseId,message,created) VALUES({:recipient},{:id},{:message},{:now})",
    { recipient, id, message, now: Date.now() },
  );
}
function history(app, owner) {
  const window = Number($os.getenv("LEMO_RIGHTS_WINDOW_DAYS")) || 180;
  const items = rows(
    app,
    `SELECT incident,min(created) AS first, max(days) AS days FROM lemo_strikes
 WHERE active=1 AND owner={:owner} AND created>{:cutoff} GROUP BY incident ORDER BY first,incident`,
    { owner, cutoff: Date.now() - Math.min(730, Math.max(1, window)) * DAY },
    { incident: "", first: 0, days: 0 },
  );
  let partsUntil = 0,
    allUntil = 0;
  for (let i = 0; i < items.length; i++) {
    const s = items[i],
      days = s.days < 0 ? (i === 0 ? 0 : i === 1 ? 7 : 30) : s.days;
    if (days === 7) partsUntil = Math.max(partsUntil, s.first + 7 * DAY);
    if (days > 7) allUntil = Math.max(allUntil, s.first + days * DAY);
  }
  return { count: items.length, partsUntil, allUntil };
}
function guard(e, old, part) {
  const r = e.record,
    status = r.getString("status");
  if (part) {
    const key = r.getString("glbKey"),
      changed = key && (!old || old.getString("glbKey") !== key);
    const sha = e.requestInfo().body?.sourceSha;
    r.set(
      "clientSha",
      changed ? (/^[a-f0-9]{64}$/.test(sha || "") ? sha : "") : old ? old.getString("clientSha") : "",
    );
    r.set(
      "rightsReview",
      changed && key.startsWith("mod-parts/") ? "checking" : old ? old.getString("rightsReview") : "",
    );
    if (old && old.getString("rightsReview") === "match" && changed) throw new ForbiddenError("请等待文件复核");
    if (r.getString("rightsReview") === "match" && status === "published") r.set("status", "pending");
  }
  if (!["published", "pending"].includes(status) || !e.auth || e.auth.id !== r.getString("authorId")) return;
  // 先前在草稿里完成加工的文件，送审时再次比对最新的认定库。
  if (part && old && old.getString("status") === "draft" && !r.getString("rightsReview")) {
    const item = file(e.app, r.id, r.getString("glbKey"));
    if (
      item?.token &&
      rows(
        e.app,
        `SELECT id FROM lemo_strikes WHERE incident={:token} AND active=1 AND NOT EXISTS
   (SELECT 1 FROM lemo_rights_review_log WHERE target={:target} AND objectKey={:key} AND action='clear' AND created>=lemo_strikes.created) LIMIT 1`,
        { token: item.token, target: r.id, key: r.getString("glbKey") },
        { id: "" },
      ).length
    ) {
      r.set("rightsReview", "match");
      r.set("status", "pending");
    }
  }
  const h = history(e.app, e.auth.id);
  if (h.allUntil > Date.now() || (part && h.partsUntil > Date.now()))
    throw new ForbiddenError("版权处理期间暂不能公开投稿，可保存草稿或到版权中心申辩");
}
function file(app, id, key) {
  return (
    rows(
      app,
      "SELECT sha,token,bytes,verified,created FROM lemo_fingerprints WHERE target={:id} AND objectKey={:key}",
      { id, key },
      { sha: "", token: "", bytes: 0, verified: 0, created: 0 },
    )[0] || null
  );
}
function fingerprint(tx, r, b, stl) {
  const sha = stl ? r.getString("clientSha") : String(b.sourceSha || "");
  const tag = String(b.sourceTag || "").toLowerCase(),
    bytes = Number(b.originalBytes);
  const valid = Number.isSafeInteger(bytes) && bytes > 0;
  const token =
    valid && (stl ? /^[a-f0-9]{32}$/.test(tag) : /^[a-f0-9]{64}$/.test(sha))
      ? stl
        ? "stl:" + tag + ":" + bytes
        : "sha256:" + sha
      : "";
  const key = r.getString("glbKey");
  run(
    tx,
    `INSERT OR REPLACE INTO lemo_fingerprints(target,objectKey,sha,token,bytes,verified,created)
 VALUES({:id},{:key},{:sha},{:token},{:bytes},{:verified},{:now})`,
    {
      id: r.id,
      key,
      sha: /^[a-f0-9]{64}$/.test(sha) ? sha : "",
      token,
      bytes: valid ? bytes : 0,
      verified: !stl && token ? 1 : 0,
      now: Date.now(),
    },
  );
  const hit =
    token &&
    rows(tx, "SELECT id FROM lemo_strikes WHERE incident={:token} AND active=1 LIMIT 1", { token }, { id: "" })
      .length;
  if (!token || hit) {
    r.set("rightsReview", "match");
    if (r.getString("status") === "published") {
      r.set("status", "pending");
      r.set("aiTicket", "");
    }
    notice(tx, "@staff", r.id, hit ? "文件指纹命中，等待人工复核" : "文件指纹不完整，等待复核");
    notice(tx, r.getString("authorId"), r.id, "改件需人工复核，暂不提供文件");
  } else if (r.getString("rightsReview") === "checking") r.set("rightsReview", "");
  return true;
}
function caseUpdate(tx, c, b, user) {
  const action = b.action,
    now = Date.now(),
    id = c.id,
    owner = c.owner;
  if (c.kind === "kits" && action === "uphold") {
    run(tx, "UPDATE lemo_claims SET verdict='upheld' WHERE id={:id}", { id });
  } else if (action === "uphold" || action === "adjust") {
    if (!c.hold || !owner || b.confirm !== true || !["auto", "0", "7", "30", "180"].includes(b.penalty))
      throw new BadRequestError("请核实后确认处置范围");
    if ((action === "adjust") !== (c.verdict === "upheld")) throw new BadRequestError("请核对当前认定");
    const snap = JSON.parse(c.snapshot),
      current = tx.findRecordById(c.kind, c.target);
    if (action === "uphold" && c.kind === "mod_parts" && current.getString("glbKey") !== snap.key)
      throw new BadRequestError("文件版本发生变化，请重新核验");
    const f = c.kind === "mod_parts" && snap.key ? file(tx, c.target, snap.key) : null;
    const incident = f?.token || c.kind + ":" + c.target;
    const days = b.penalty === "auto" ? -1 : Number(b.penalty);
    run(
      tx,
      `INSERT INTO lemo_strikes(id,owner,incident,created,days,active) VALUES({:id},{:owner},{:incident},{:now},{:days},1)
   ON CONFLICT(id) DO UPDATE SET days=excluded.days,active=1`,
      { id, owner, incident, now, days },
    );
    run(tx, "UPDATE lemo_claims SET verdict='upheld' WHERE id={:id}", { id });
  } else if (action === "restore") {
    run(tx, "UPDATE lemo_strikes SET active=0 WHERE id={:id}", { id });
    run(tx, "UPDATE lemo_claims SET verdict='reversed' WHERE id={:id}", { id });
  }
  const due = ["close", "restore", "uphold", "adjust"].includes(action)
    ? 0
    : now + (action === "counter" ? 2 : 1) * DAY;
  run(tx, "UPDATE lemo_claims SET due={:due} WHERE id={:id}", { due, id });
  const inbound = ["counter", "supplement", "provide"].includes(action);
  notice(tx, inbound ? "@staff" : owner, id, inbound ? "版权案件收到新材料" : "版权案件有新处理结果，请查阅说明");
}
function counts(app) {
  return rows(
    app,
    `SELECT count(*) AS pending,coalesce(sum(due<={:now}),0) AS overdue FROM lemo_claims WHERE due>0`,
    { now: Date.now() },
    { pending: 0, overdue: 0 },
  )[0];
}
function desk(e, b, user, admin) {
  const app = e.app;
  if (!user) throw new ForbiddenError();
  if (b.action === "inbox") {
    const recipient = admin ? "@staff" : user;
    const notices = rows(
      app,
      "SELECT seq,caseId,message,created,seen FROM lemo_rights_notices WHERE recipient={:recipient} ORDER BY seq DESC LIMIT 20",
      { recipient },
      { seq: 0, caseId: "", message: "", created: 0, seen: 0 },
    );
    const stats = admin ? counts(app) : { pending: 0, overdue: 0 };
    const files = rows(
      app,
      `SELECT count(*) AS n FROM mod_parts WHERE ${admin ? "rightsReview IN ('match','legacy')" : "authorId={:user} AND (rightsReview IN ('match','legacy') OR (rightsStamp='' AND status='published' AND glbKey!=''))"}`,
      { user },
      { n: 0 },
    )[0].n;
    return { notices, pending: stats.pending, overdue: stats.overdue, files, history: history(app, user) };
  }
  if (b.action === "seen") {
    if (!Number.isSafeInteger(b.seq)) throw new BadRequestError();
    run(app, "UPDATE lemo_rights_notices SET seen=1 WHERE recipient={:recipient} AND seq<={:seq}", {
      recipient: admin ? "@staff" : user,
      seq: b.seq,
    });
    return { ok: true };
  }
  if (!admin) throw new ForbiddenError();
  if (b.action === "export") {
    const c = rows(
      app,
      `SELECT id,kind,target,owner,identity,contact,work,evidence,snapshot,created,updated,revision,state,hold,verdict,counter FROM lemo_claims WHERE id={:id}`,
      { id: b.id },
      {
        id: "",
        kind: "",
        target: "",
        owner: "",
        identity: "",
        contact: "",
        work: "",
        evidence: "",
        snapshot: "",
        created: 0,
        updated: 0,
        revision: 0,
        state: "",
        hold: "",
        verdict: "",
        counter: "",
      },
    )[0];
    if (!c) throw new NotFoundError();
    const events = rows(
      app,
      "SELECT revision,actor,action,note,reply,created FROM lemo_claim_log WHERE id={:id} ORDER BY revision",
      { id: c.id },
      { revision: 0, actor: "", action: "", note: "", reply: "", created: 0 },
    );
    const image = JSON.parse(c.snapshot);
    const penalties = rows(
      app,
      "SELECT incident,created,days,active FROM lemo_strikes WHERE id={:id}",
      { id: c.id },
      { incident: "", created: 0, days: 0, active: 0 },
    );
    const reviews = rows(
      app,
      "SELECT action,note,actor,created FROM lemo_rights_review_log WHERE target={:id} AND objectKey={:key} ORDER BY seq",
      { id: c.target, key: image.key || "" },
      { action: "", note: "", actor: "", created: 0 },
    );
    return {
      item: c,
      events,
      penalties,
      reviews,
      file: file(app, c.target, image.key || ""),
      exportedAt: Date.now(),
      by: user,
    };
  }
  if (b.action === "files") {
    const offset = Number.isSafeInteger(b.offset) && b.offset > 0 ? b.offset : 0;
    return {
      files: rows(
        app,
        `SELECT id,title,license,rightsReview,updated,authorId,rightsStamp,
    coalesce((SELECT token FROM lemo_fingerprints WHERE target=mod_parts.id AND objectKey=glbKey),'') AS fingerprint FROM mod_parts
   WHERE rightsReview IN ('match','legacy') OR (rightsStamp='' AND status='published' AND glbKey!='' AND license!='online')
   ORDER BY rightsReview DESC,updated DESC,id LIMIT 31 OFFSET {:offset}`,
        { offset },
        {
          id: "",
          title: "",
          license: "",
          rightsReview: "",
          updated: "",
          authorId: "",
          rightsStamp: "",
          fingerprint: "",
        },
      ),
    };
  }
  if (b.action === "flag" || b.action === "clear") {
    if (typeof b.note !== "string" || b.note.trim().length < 5 || b.note.length > 500)
      throw new BadRequestError("请填写核验依据");
    app.runInTransaction((tx) => {
      const r = tx.findRecordById("mod_parts", b.id),
        review = r.getString("rightsReview");
      if (r.getString("updated") !== b.updated || r.getBool("rightsPaused"))
        throw new ApiError(409, "请刷新或先处理关联投诉");
      if (
        b.action === "flag"
          ? review || r.getString("rightsStamp") || !r.getString("glbKey") || r.getString("status") !== "published"
          : !["match", "legacy"].includes(review)
      )
        throw new BadRequestError();
      if (b.action === "clear" && review === "legacy" && !r.getString("rightsStamp"))
        throw new BadRequestError("请先由作者补签授权");
      r.set("rightsReview", b.action === "flag" ? "legacy" : "");
      r.set("rev", r.getInt("rev") + 1);
      tx.save(r);
      run(
        tx,
        `INSERT INTO lemo_rights_review_log(target,objectKey,action,note,actor,created) VALUES({:id},{:key},{:action},{:note},{:user},{:now})`,
        { id: r.id, key: r.getString("glbKey"), action: b.action, note: b.note, user, now: Date.now() },
      );
      notice(
        tx,
        r.getString("authorId"),
        r.id,
        b.action === "flag" ? "历史文件已暂停，请编辑作品补充授权" : "文件复核已解除，公开仍须通过原审核",
      );
    });
    return { ok: true };
  }
  throw new BadRequestError();
}
module.exports = { desk, guard, caseUpdate, fingerprint, file, counts, rows, run, notice, history };
