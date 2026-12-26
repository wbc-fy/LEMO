// 状态变更与审计必须同时成功。回执持有者不等同于账号所有者。
function field(value, min, max) {
  if (typeof value !== "string" || value.trim().length < min || value.length > max)
    throw new BadRequestError("请核对填写内容和长度");
  return value.trim();
}

function change(app, item, decision, actor, note, reply, appeal) {
  const data = {
    id: item.id,
    revision: item.revision,
    actor,
    decision,
    note,
    reply,
    appeal,
    status: appeal ? "pending" : decision === "reviewing" ? "reviewing" : "closed",
    updated: Date.now(),
  };
  app.runInTransaction((tx) => {
    const result = tx
      .db()
      .newQuery(
        `UPDATE lemo_tickets SET
      status={:status}, updated={:updated}, revision=revision+1,
      decision={:decision}, reply={:reply},
      appeal=CASE WHEN {:appeal}='' THEN appeal ELSE {:appeal} END
      WHERE id={:id} AND revision={:revision}`,
      )
      .bind(data)
      .execute();
    if (!result.rowsAffected()) throw new ApiError(409, "记录已更新，请刷新");
    tx.db()
      .newQuery(
        `INSERT INTO lemo_ticket_events(ticket,revision,actor,created,decision,note,reply)
      VALUES({:id},{:revision}+1,{:actor},{:updated},{:decision},{:note},{:reply})`,
      )
      .bind(data)
      .execute();
  });
}

function submit(e) {
  const body = e.requestInfo().body || {};
  const query = body.ticket !== undefined;
  const read = query && body.appeal === undefined;
  require(__hooks + "/_ratecounters.js").enforce(e, [
    {
      bucket: (read ? "appeal-read:" : "appeal:") + $security.sha256(e.realIP()),
      windowSeconds: 3600,
      limitEnv: read ? "LEMO_TICKET_READ" : "LEMO_TICKET_WRITE",
      fallback: read ? 60 : 5,
      message: "请求频繁，请稍后重试",
    },
  ]);
  if (!query) {
    if (!["report", "complaint", "appeal", "guardian", "bullying", "guardianAppeal"].includes(body.kind)) throw new BadRequestError("请选择类型");
    const detail = field(body.detail, 8, 800);
    const ticket = $security.randomString(32);
    e.app
      .db()
      .newQuery(
        `INSERT INTO lemo_tickets(id,proof,kind,detail,created,updated)
      VALUES({:id},{:proof},{:kind},{:detail},{:now},{:now})`,
      )
      .bind({
        id: $security.randomString(15),
        proof: $security.sha256(ticket),
        kind: body.kind,
        detail,
        now: Date.now(),
      })
      .execute();
    return { ticket };
  }
  const rows = arrayOf(
    new DynamicModel({ id: "", revision: 0, status: "", reply: "", decision: "", eligible: 0 }),
  );
  e.app
    .db()
    .newQuery(
      `SELECT id,revision,status,reply,decision,
    (status='closed' AND kind!='appeal' AND appeal='') AS eligible
    FROM lemo_tickets WHERE proof={:proof}`,
    )
    .bind({ proof: $security.sha256(field(body.ticket, 32, 32)) })
    .all(rows);
  if (!rows.length) throw new BadRequestError("请核对回执码");
  const item = rows[0];
  if (read)
    return { status: item.status, reply: item.reply, decision: item.decision, canAppeal: !!item.eligible };
  if (!item.eligible) throw new BadRequestError("当前不可申请复核");
  change(e.app, item, "reopened", "", "", "", field(body.appeal, 8, 800));
  return { status: "pending", canAppeal: false };
}

function review(e) {
  if (!e.auth.getBool("isAdmin") || e.auth.getBool("isBanned")) throw new ForbiddenError();
  const body = e.requestInfo().body || {};
  if (body.countOnly === true) {
    const counts = new DynamicModel({ pending: 0 });
    e.app.db().newQuery("SELECT COUNT(*) AS pending FROM lemo_tickets WHERE status!='closed'").one(counts);
    return counts;
  }
  if (body.id !== undefined) {
    const rows = arrayOf(new DynamicModel({ id: "", revision: 0, status: "", isAppeal: 0 }));
    e.app
      .db()
      .newQuery(
        "SELECT id,revision,status,(kind='appeal' OR appeal!='') AS isAppeal FROM lemo_tickets WHERE id={:id}",
      )
      .bind({ id: field(body.id, 15, 15) })
      .all(rows);
    const item = rows[0];
    if (!item || item.status === "closed" || item.revision !== body.revision)
      throw new ApiError(409, "记录已更新，请刷新");
    const decisions = item.isAppeal
      ? ["upheld", "corrected"]
      : ["removed", "restricted", "dismissed", "explained"];
    if (item.status === "pending") decisions.push("reviewing");
    if (!decisions.includes(body.decision)) throw new BadRequestError("请选择有效处置");
    change(
      e.app,
      item,
      body.decision,
      e.auth.id,
      field(body.note, 4, 500),
      body.decision === "reviewing" ? "" : field(body.reply, 4, 500),
      "",
    );
    return { saved: true };
  }
  const offset = Number.isSafeInteger(body.page) && body.page > 0 && body.page < 1000000 ? body.page * 10 : 0;
  if (body.changes) {
    const changes = arrayOf(
      new DynamicModel({ seq: 0, kind: "", target: "", previous: "", current: "", created: 0 }),
    );
    e.app
      .db()
      .newQuery("SELECT * FROM lemo_safety_changes ORDER BY seq DESC LIMIT 11 OFFSET {:offset}")
      .bind({ offset })
      .all(changes);
    return { changes: Array.from(changes).slice(0, 10), items: [], more: changes.length > 10 };
  }
  const items = arrayOf(
    new DynamicModel({
      id: "",
      kind: "",
      detail: "",
      appeal: "",
      status: "",
      revision: 0,
      created: 0,
      updated: 0,
    }),
  );
  const order = body.closed ? "status='closed' ORDER BY updated DESC" : "status!='closed' ORDER BY updated";
  e.app
    .db()
    .newQuery(
      "SELECT id,kind,detail,appeal,status,revision,created,updated FROM lemo_tickets WHERE " +
        order +
        ",id LIMIT 11 OFFSET {:offset}",
    )
    .bind({ offset })
    .all(items);
  const result = [];
  for (let i = 0; i < Math.min(items.length, 10); i++) {
    const events = arrayOf(
      new DynamicModel({ actor: "", created: 0, decision: "", note: "", reply: "", revision: 0 }),
    );
    e.app
      .db()
      .newQuery(
        "SELECT actor,created,decision,note,reply,revision FROM lemo_ticket_events WHERE ticket={:id} ORDER BY revision",
      )
      .bind({ id: items[i].id })
      .all(events);
    result.push({ item: items[i], events });
  }
  return { items: result, more: items.length > 10 };
}

function cleanup(app, now) {
  // 法定保全另行受控归档，仅清理已满 60 天的公开历史，不延长私人数据生命周期。
  app
    .db()
    .newQuery("DELETE FROM lemo_public_history WHERE changed < {:before}")
    .bind({ before: now - 60 * 86400000 })
    .execute();
  app
    .db()
    .newQuery("DELETE FROM lemo_safety_changes WHERE created<{:before}")
    .bind({ before: now - 200 * 86400000 })
    .execute();
  app
    .db()
    .newQuery("DELETE FROM lemo_tickets WHERE status='closed' AND updated<{:before}")
    .bind({ before: now - 200 * 86400000 })
    .execute();
}
module.exports = { submit, review, cleanup };
