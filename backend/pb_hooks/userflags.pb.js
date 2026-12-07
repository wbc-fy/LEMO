/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 安全债收口（TODO §2）配套只读通道：users 四特权字段 hidden=true 后
 * （迁移 1795500000），本人/管理员读特权位改走这里，REST 公开面不再返回。
 *   - GET /api/lemo/self-flags：本人四字段（isAdmin/isBanned/bannedUntil/verified）。
 *     消费方：getCurrentUser overlay / checkAdmin / subscribeSelfBan（realtime
 *     payload 亦不含 hidden 字段，事件只作触发器）。
 *   - GET /api/lemo/user-flags?ids=a,b,c：管理员批量（≤50），供 UsersPanel 列表 overlay。
 * 铁律：路径全仓唯一（self-flags/user-flags/set-user-flag 新占）；handler 自包含内联；e.json 终止
 * （routerAdd 先例 events.pb.js）；不注册 record 钩子，不碰 guard 回滚链。
 * 写路径（2026-11-22 D1 修）：hidden 字段在 API 层被 PB 剥离非超管写入（实证：admin PATCH
 *   users {isAdmin:true,official:true} → 200 但 official 生效 isAdmin 丢弃），故管理员写
 *   五特权键改走 POST /api/lemo/set-user-flag：e.auth 实时判 admin + app.save 直写绕剥离；
 *   非管理员 403、游客 401、白名单外字段 400。guard 的 users update 回滚链照旧兜底直连 REST。
 */
routerAdd("GET", "/api/lemo/self-flags", (e) => {
  try {
    const auth = e.auth;
    if (!auth || auth.collection().name !== "users") return e.json(401, { ok: false, error: "请先登录" });
    const rec = e.app.findRecordById("users", auth.id);
    return e.json(200, {
      ok: true,
      isAdmin: rec.getBool("isAdmin"),
      isBanned: rec.getBool("isBanned"),
      bannedUntil: rec.getString("bannedUntil"),
      verified: rec.getBool("verified"),
    });
  } catch (err) {
    console.log("[userflags] self-flags 异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
});

routerAdd("GET", "/api/lemo/user-flags", (e) => {
  try {
    const auth = e.auth;
    if (!auth || auth.collection().name !== "users") return e.json(401, { ok: false, error: "请先登录" });
    const me = e.app.findRecordById("users", auth.id);
    if (!me.getBool("isAdmin")) return e.json(403, { ok: false, error: "没有权限查看他人特权标记" });
    const ids = String((e.requestInfo().query || {}).ids || "").split(",").filter(Boolean).slice(0, 50);
    if (!ids.length) return e.json(400, { ok: false, error: "缺少 ids" });
    const out = {};
    for (let i = 0; i < ids.length; i++) {
      try {
        const r = e.app.findRecordById("users", ids[i]);
        out[ids[i]] = {
          isAdmin: r.getBool("isAdmin"),
          isBanned: r.getBool("isBanned"),
          bannedUntil: r.getString("bannedUntil"),
          verified: r.getBool("verified"),
        };
      } catch (err2) { /* 查无此人 = 跳过，不整批失败 */ }
    }
    return e.json(200, { ok: true, flags: out });
  } catch (err) {
    console.log("[userflags] user-flags 异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
});
/* ---------- D1（2026-11-22）：管理员写五特权键通道 ----------
 * hidden 字段非超管 API 写入被 PB 剥离 → /admin 指认/封禁曾静默无效。
 * 本路由 e.auth 实时读库判 admin（撤权即时生效），app.save 直写绕 API 剥离；
 * 白名单五键、bool 键型检、目标不存在 404。超管亦可走（/_/ 之外的脚本通道）。 */
routerAdd("POST", "/api/lemo/set-user-flag", (e) => {
  try {
    const auth = e.auth;
    if (!auth) return e.json(401, { ok: false, error: "请先登录" });
    const isSuper = auth.isSuperuser();
    if (!isSuper) {
      // 非超管身份必须是 users 行且实时 isAdmin（worker 等他集合 token 查无 → 401）
      let me;
      try {
        me = e.app.findRecordById("users", auth.id);
      } catch (err) {
        return e.json(401, { ok: false, error: "请先登录" });
      }
      if (!me.getBool("isAdmin")) return e.json(403, { ok: false, error: "需要管理员权限" });
    }
    const body = e.requestInfo().body || {};
    const id = String(body.id || "");
    const patch = body.patch || {};
    const keys = Object.keys(patch);
    if (!id || !keys.length) return e.json(400, { ok: false, error: "缺 id 或 patch" });
    const BOOL_KEYS = ["isAdmin", "official", "verified", "isBanned"];
    for (const k of keys) {
      if (BOOL_KEYS.indexOf(k) === -1 && k !== "bannedUntil") return e.json(400, { ok: false, error: "字段不在特权白名单: " + k });
      if (k === "bannedUntil" ? typeof patch[k] !== "string" : typeof patch[k] !== "boolean") {
        return e.json(400, { ok: false, error: "字段值类型不符: " + k });
      }
    }
    let rec;
    try {
      rec = e.app.findRecordById("users", id);
    } catch (err) {
      return e.json(404, { ok: false, error: "用户不存在" });
    }
    for (const k of keys) {
      if (k === "bannedUntil") {
        // JSVM rec.set 日期列不吃 API 路径的空格无毫秒形（生产实证写空）→ 归一 PB 规范形
        const raw = String(patch[k]);
        const d = new Date(raw.replace(" ", "T") + (raw.endsWith("Z") ? "" : "Z"));
        if (isNaN(d.getTime())) return e.json(400, { ok: false, error: "bannedUntil 格式不合法" });
        rec.set(k, d.toISOString().replace("T", " "));
      } else {
        rec.set(k, patch[k]);
      }
    }
    /* R-05（第二轮）：封禁/解封副作用由 users 的 SQLite 触发器在同一事务内完成
       （isBanned/bannedUntil + tokenKey + user_sanctions active/until）。
       本路由只负责把字段写入 users；不要再在这里重复写 tokenKey/处罚表。 */
    e.app.save(rec);
    const out = { ok: true, id };
    for (const k of keys) out[k] = k === "bannedUntil" ? rec.getString(k) : rec.getBool(k);
    return e.json(200, out);
  } catch (err) {
    console.log("[userflags] set-user-flag 异常: " + err);
    return e.json(503, { ok: false, error: "特权标记写入失败，请稍后重试" });
  }
});

/* R-05：临时封禁到期语义——每 5 分钟把过期 isBanned 清掉；users 上的 unban
   触发器会在同一事务里把 user_sanctions.active 关闭。永久封禁（2099 哨兵）不受影响。 */
/* 第二轮复审：到期解封**不再轮换 tokenKey**——否则用户解封后新登录的会话会被
   下一轮 cron 再次踢掉。封禁时轮换一次即可；到期只清 isBanned/bannedUntil。
   处罚表单独清理，覆盖原用户已删除（users 已无行）的临时处罚。
   ⚠ JSVM 铁律：handler 隔离作用域，SQL 字面量必须写在 handler 体内，不能提顶层常量。 */
cronAdd("lemo_ban_sanctions_expire", "*/5 * * * *", () => {
  try {
    const now = new Date().toISOString().replace("T", " ");
    const res = $app.db().newQuery(
      "UPDATE users SET isBanned = 0, bannedUntil = '' " +
      "WHERE isBanned = 1 AND bannedUntil != '' AND bannedUntil < {:n}"
    ).bind({ n: now }).execute();
    const closed = $app.db().newQuery(
      "UPDATE user_sanctions SET active = 0, updated = strftime('%Y-%m-%d %H:%M:%fZ','now') " +
      "WHERE active = 1 AND until != '' AND until < {:n}"
    ).bind({ n: now }).execute();
    if (res.rowsAffected() > 0 || closed.rowsAffected() > 0) {
      console.log(
        "[userflags] 临时封禁到期：解封 " + res.rowsAffected() + " 个账号，关闭 " + closed.rowsAffected() + " 条处罚"
      );
    }
  } catch (err) {
    console.log("[userflags] 临时封禁到期清理失败（下次重试）: " + err);
  }
});

/* 运维/测试可触发的同一套到期清理（管理员权限；cron 与路由行为一致）。
   用于真实 PB 集成测试和故障后手动补扫；不改变业务状态机。 */
routerAdd("POST", "/api/lemo/sanctions/sweep", (e) => {
  try {
    const auth = e.auth;
    if (!auth) return e.json(401, { ok: false, error: "请先登录" });
    let isAdmin = false;
    try { isAdmin = auth.isSuperuser() || auth.getBool("isAdmin"); } catch (err) { isAdmin = false; }
    if (!isAdmin) return e.json(403, { ok: false, error: "需要管理员权限" });
    const now = new Date().toISOString().replace("T", " ");
    const unbanned = $app.db().newQuery(
      "UPDATE users SET isBanned = 0, bannedUntil = '' " +
      "WHERE isBanned = 1 AND bannedUntil != '' AND bannedUntil < {:n}"
    ).bind({ n: now }).execute().rowsAffected();
    const closed = $app.db().newQuery(
      "UPDATE user_sanctions SET active = 0, updated = strftime('%Y-%m-%d %H:%M:%fZ','now') " +
      "WHERE active = 1 AND until != '' AND until < {:n}"
    ).bind({ n: now }).execute().rowsAffected();
    return e.json(200, { ok: true, unbanned, closed });
  } catch (err) {
    console.log("[userflags] 处罚到期补扫失败: " + err);
    return e.json(503, { ok: false, error: "到期补扫失败，请稍后重试" });
  }
});
