// 年龄段由服务端写入隐藏字段。适龄阅读无需配对，家庭管理仅能收紧限制。
const teens = ["14-15", "16-17"],
  version = "2026-12-26.2";
function registration(b, strict) {
  if (b.ageBand === "pending" && b.acceptedRevision === version) return "pending";
  const value = b.ageBand;
  if (value === undefined && !strict) return "";
  if (!["adult", ...teens].includes(value))
    throw new BadRequestError("请选择年龄段。未满14周岁暂不开放自行注册");
  return value;
}
function minor(r) {
  return !!r && ["pending", "child", ...teens].includes(r.getString("youthBand"));
}
function social(r) {
  if (!r || r.isSuperuser()) return;
  if (minor(r)) throw new ForbiddenError("未成年人模式下无法公开互动");
  if (r.getString("youthBand") !== "adult" && $os.getenv("LEMO_SECURITY_STRICT") === "1")
    throw new ForbiddenError("请先在隐私与账号中确认年龄");
}
function blocked(app, id) {
  if (!id) return false;
  return !!minor(app.findRecordsByFilter("users", "id={:id}", "", 1, 0, { id })[0]);
}
const minute = 60000;
function clock(now) {
  const date = new Date(now + 480 * minute);
  return { day: date.toISOString().slice(0, 10), night: date.getUTCHours() < 6 || date.getUTCHours() >= 22 };
}
function max(band) {
  return band === "14-15" ? 60 : band === "16-17" ? 120 : 0;
}
function allowance(now, t, cap) {
  const { day, night } = clock(now);
  const same = day === t.day;
  const used = same ? t.used : 0,
    until = same ? t.untilMs : 0;
  const series = same && now - until < 10 * minute ? t.series : 0;
  const reason = night
    ? "夜间休息中"
    : !cap
      ? "暂停使用"
      : used > cap
        ? "今日额度已用完"
        : now < until
          ? ""
          : used >= cap
            ? "今日额度已用完"
            : series >= 30
              ? "连续使用已满30分钟，请休息10分钟"
              : "";
  return { day, used, series, until, reason };
}
function usage(tx, id) {
  const rows = arrayOf(new DynamicModel({ day: "", used: 0, series: 0, untilMs: 0 }));
  tx.db()
    .newQuery("SELECT day,used,series,untilMs FROM lemo_youth_time WHERE owner={:id}")
    .bind({ id })
    .all(rows);
  return rows[0] || {};
}
function links(tx, where, args) {
  const rows = arrayOf(
    new DynamicModel({ ref: "", owner: "", guardian: "", state: "", cap: 0, updated: 0, expires: 0 }),
  );
  tx.db()
    .newQuery("SELECT ref,owner,guardian,state,cap,updated,expires FROM lemo_youth WHERE " + where)
    .bind(args)
    .all(rows);
  return Array.from(rows);
}
function log(tx, ref, actor, action, now, minutes = 0) {
  tx.db()
    .newQuery(
      "INSERT INTO lemo_youth_events(ref,actor,action,at,version,minutes) VALUES({:ref},{:actor},{:action},{:now},{:version},{:minutes})",
    )
    .bind({ ref, actor, action, now, version, minutes })
    .execute();
}
function validGuardian(tx, id) {
  const g = tx.findRecordsByFilter("users", "id={:id}", "", 1, 0, { id })[0];
  if (!g) return false;
  return (
    !g.getBool("isBanned") &&
    g.getString("youthBand") === "adult" &&
    ($os.getenv("LEMO_SMS_ENABLED") !== "1" || require(__hooks + "/_phoneGate.js").bound(g))
  );
}
function status(tx, me, now, play) {
  const id = me.id,
    band = me.getString("youthBand");
  const out = {
    band,
    required: !band && $os.getenv("LEMO_SECURITY_STRICT") === "1",
    version,
  };
  if (band === "pending") return { ...out, band: "", onboarding: true, required: true };
  if (!teens.includes(band)) return out;
  const row = links(tx, "owner={:id}", { id })[0];
  // 配对请求本身不阻止阅读。已生效的家庭限额仍优先，失效的监护身份不能放宽它。
  let cap = max(band);
  if (row?.state === "active") cap = validGuardian(tx, row.guardian) ? Math.min(cap, row.cap) : 0;
  if (cap && (!row || row.state !== "active")) {
    const hold = new DynamicModel({ paused: 0 });
    tx.db().newQuery(
      "SELECT EXISTS(SELECT 1 FROM lemo_youth_events WHERE actor={:id} AND action='hold' AND at>={:day}) paused",
    ).bind({ id, day: Date.parse(clock(now).day + "T00:00:00+08:00") }).one(hold);
    if (hold.paused) cap = 0;
  }
  const time = allowance(now, usage(tx, id), cap);
  Object.assign(out, {
    state: row?.state || "none",
    ref: row?.ref || "",
    cap,
    used: time.used,
    reason: time.reason,
  });
  if (!play || time.reason) return out;
  if (now >= time.until) {
    time.until = Math.min(now + minute, Date.parse(time.day + "T22:00:00+08:00"));
    tx.db()
      .newQuery(
        "INSERT OR REPLACE INTO lemo_youth_time(owner,day,used,series,untilMs) VALUES({:id},{:day},{:used},{:series},{:until})",
      )
      .bind({ id, day: time.day, used: time.used + 1, series: time.series + 1, until: time.until })
      .execute();
    out.used++;
  }
  out.seconds = Math.floor((time.until - now) / 1000);
  return out;
}
function change(tx, me, b, now) {
  const id = me.id,
    band = me.getString("youthBand"),
    action = b.action;
  if (action === "declare") {
    if (
      (band && band !== "pending" && band !== "adult") ||
      !["adult", "child", ...teens].includes(b.band) ||
      band === b.band ||
      (me.getBool("isAdmin") && b.band !== "adult")
    )
      throw new ForbiddenError("年龄更正请通过帮助中心核验");
    if (links(tx, "guardian={:id}", { id }).length) throw new BadRequestError("请先撤回现有监护授权");
    me.set("youthBand", b.band);
    tx.save(me);
    if (minor(me)) {
      tx.db().newQuery("DELETE FROM push_devices WHERE owner={:id}").bind({ id }).execute();
    }
    log(tx, "", id, action, now);
    return status(tx, me, now, false);
  }
  if (action === "invite") {
    if (!teens.includes(band)) throw new ForbiddenError();
    const code = $security.randomString(24),
      ref = $security.randomString(15);
    const result = tx
      .db()
      .newQuery(
        `INSERT INTO lemo_youth(owner,ref,state,code,expires,updated)
 VALUES({:id},{:ref},'invite',{:hash},{:expires},{:now})
 ON CONFLICT(owner) DO UPDATE SET ref=excluded.ref,code=excluded.code,expires=excluded.expires,updated=excluded.updated WHERE state='invite'`,
      )
      .bind({ id, ref, hash: $security.sha256(code), expires: now + 10 * minute, now })
      .execute();
    if (!result.rowsAffected()) throw new ApiError(409, "已有申请，请先撤回");
    return { ...status(tx, me, now, false), code };
  }
  if (action === "consent") {
    if (
      !validGuardian(tx, id) ||
      b.consent !== true ||
      b.version !== version ||
      typeof b.code !== "string" ||
      !/^\w{24}$/.test(b.code)
    )
      throw new ForbiddenError("请核实成年账号、绑定状态和同意选项");
    const row = links(tx, "state='invite' AND code={:hash} AND expires>{:now}", {
      hash: $security.sha256(b.code),
      now,
    })[0];
    if (!row || row.owner === id) throw new BadRequestError("配对码无效或已过期");
    const cap = max(tx.findRecordById("users", row.owner).getString("youthBand"));
    if (!cap) throw new ForbiddenError();
    const res = tx
      .db()
      .newQuery(
        "UPDATE lemo_youth SET state='pending',guardian={:id},code='',cap={:cap},updated={:now} WHERE ref={:ref} AND state='invite'",
      )
      .bind({ id, cap, now, ref: row.ref })
      .execute();
    if (!res.rowsAffected()) throw new ApiError(409, "授权已变化");
    log(tx, row.ref, id, action, now, cap);
    return { ref: row.ref };
  }
  if (action === "queue") {
    if (!me.getBool("isAdmin")) throw new ForbiddenError();
    return {
      items: links(tx, "state='pending' ORDER BY updated LIMIT 20", {}).map((r) => ({
        ref: r.ref,
        owner: r.owner,
        guardian: r.guardian,
        at: r.updated,
      })),
    };
  }
  if (action === "family") {
    if (band !== "adult") throw new ForbiddenError();
    return {
      items: links(tx, "guardian={:id} ORDER BY updated DESC", { id }).map((r) => ({
        ref: r.ref,
        state: r.state,
        ...(r.state === "active"
          ? { cap: r.cap, max: max(tx.findRecordById("users", r.owner).getString("youthBand")) }
          : {}),
      })),
    };
  }
  if (typeof b.ref !== "string" || !/^\w{15}$/.test(b.ref)) throw new BadRequestError();
  const row = links(tx, "ref={:ref}", { ref: b.ref })[0];
  if (!row) throw new ApiError(409, "记录已更新");
  if (action === "withdraw" && (row.owner === id || row.guardian === id)) {
    // 撤回后不保留双方关联；当日不能靠解除关系绕开已生效的暂停或缩短时长。
    if (row.state === "active") log(tx, "", row.owner, "hold", now);
    tx.db().newQuery("DELETE FROM lemo_youth WHERE ref={:ref}").bind({ ref: row.ref }).execute();
  } else if (action === "limit" && row.guardian === id && row.state === "active") {
    if (
      !Number.isInteger(b.minutes) ||
      b.minutes < 0 ||
      b.minutes > max(tx.findRecordById("users", row.owner).getString("youthBand"))
    )
      throw new BadRequestError("请核对分龄上限");
    tx.db()
      .newQuery("UPDATE lemo_youth SET cap={:cap},updated={:now} WHERE ref={:ref}")
      .bind({ cap: b.minutes, now, ref: row.ref })
      .execute();
  } else if (
    ["approve", "reject"].includes(action) &&
    me.getBool("isAdmin") &&
    id !== row.owner &&
    id !== row.guardian &&
    row.state === "pending"
  ) {
    if (action === "approve") {
      if (now - row.updated >= 7 * 86400000) throw new BadRequestError("申请已过期");
      if (b.verified !== true || !validGuardian(tx, row.guardian))
        throw new ForbiddenError("请先独立核验监护关系");
      tx.db()
        .newQuery("UPDATE lemo_youth SET state='active',updated={:now} WHERE ref={:ref}")
        .bind({ now, ref: row.ref })
        .execute();
    } else tx.db().newQuery("DELETE FROM lemo_youth WHERE ref={:ref}").bind({ ref: row.ref }).execute();
  } else throw new ForbiddenError();
  log(tx, row.ref, id, action, now, action === "limit" ? b.minutes : 0);
  return { ok: true };
}
function handle(e) {
  const b = e.requestInfo().body || {},
    id = e.auth.id;
  if (b.accountId !== id || e.auth.getBool("isBanned") || e.auth.getString("email") === "demo@lemo.local")
    throw new ForbiddenError();
  if (b.action === "status") return status(e.app, e.auth, Date.now(), false);
  const discover = b.action === "discover";
  const play = b.action === "minute" || discover;
  // 新注册首次选择免验密。更正、监护操作仍须验证身份。
  const band = e.auth.getString("youthBand");
  const firstDeclaration = b.action === "declare" && (band === "pending" || (!band && b.band === "adult"));
  require(__hooks + "/_ratecounters.js").enforce(e, [
    {
      bucket: (play ? "youth-minute:" : "youth-auth:") + id,
      windowSeconds: 300,
      limitEnv: "LEMO_YOUTH_LIMIT",
      fallback: play ? 35 : 20,
      message: "操作频繁，请稍后重试",
    },
  ]);
  if (
    !play &&
    !firstDeclaration &&
    (typeof b.password !== "string" ||
      !b.password ||
      b.password.length > 256 ||
      !e.auth.validatePassword(b.password))
  )
    throw new ForbiddenError("请核对本人密码");
  let out;
  e.app.runInTransaction((tx) => {
    const me = tx.findRecordById("users", id);
    if (me.getBool("isBanned") || me.getString("updated") !== e.auth.getString("updated"))
      throw new ForbiddenError("请刷新账号");
    if (firstDeclaration && me.getString("youthBand") !== band) throw new ForbiddenError("请刷新账号");
    out = play ? status(tx, me, Date.now(), true) : change(tx, me, b, Date.now());
  });
  if (discover && teens.includes(out.band) && out.seconds > 0)
    out.feed = require(__hooks + "/_youthFeed.js").discover(e.app, id);
  return out;
}
function cleanup(app, now) {
  app
    .db()
    .newQuery(
      "DELETE FROM lemo_youth WHERE (state='invite' AND expires<={:now}) OR (state='pending' AND updated<{:now}-604800000) OR (guardian!='' AND NOT EXISTS (SELECT 1 FROM users WHERE id=guardian))",
    )
    .bind({ now })
    .execute();
  app
    .db()
    .newQuery("DELETE FROM lemo_youth_time WHERE untilMs<{:cut}")
    .bind({ cut: now - 86400000 })
    .execute();
  app
    .db()
    .newQuery(
      "DELETE FROM lemo_youth_events WHERE at<{:cut} AND NOT EXISTS (SELECT 1 FROM lemo_youth WHERE ref=lemo_youth_events.ref)",
    )
    .bind({ cut: now - 200 * 86400000 })
    .execute();
}
module.exports = { version, registration, minor, social, blocked, allowance, clock, handle, cleanup };
