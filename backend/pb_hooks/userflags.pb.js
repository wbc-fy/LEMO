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
    return e.json(500, { ok: false, error: String(err) });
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
    return e.json(500, { ok: false, error: String(err) });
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
    const wasBanned = rec.getBool("isBanned");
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
    /* R-05：封禁 = 立即吊销旧 JWT + 独立处罚记录；解封 = 仅关闭 active，不清历史。 */
    if (Object.prototype.hasOwnProperty.call(patch, "isBanned")) {
      const nowBanned = Boolean(patch.isBanned);
      if (nowBanned && !wasBanned) {
        try {
          rec.set("tokenKey", $security.randomString(50));
          const until = String(patch.bannedUntil || rec.getString("bannedUntil") || "");
          let existing = null;
          try {
            existing = e.app.findFirstRecordByFilter(
              "user_sanctions", "userId = {:u} && active = true", { u: id }
            );
          } catch (err) { existing = null; }
          if (existing) {
            existing.set("active", true);
            existing.set("handle", rec.getString("handle") || "");
            existing.set("until", until);
            existing.set("reason", String(body.reason || existing.getString("reason") || "管理员封禁").slice(0, 500));
            existing.set("createdBy", auth.id);
            e.app.save(existing);
          } else {
            const col = e.app.findCollectionByNameOrId("user_sanctions");
            e.app.save(new Record(col, {
              userId: id,
              handle: rec.getString("handle") || "",
              reason: String(body.reason || "管理员封禁").slice(0, 500),
              until: until,
              active: true,
              createdBy: auth.id,
            }));
          }
        } catch (err) {
          console.log("[userflags] 封禁处理失败（含 tokenKey/处罚记录）: " + err);
          return e.json(503, { ok: false, error: "封禁未完成：账号状态校验失败" });
        }
      } else if (!nowBanned && wasBanned) {
        try {
          const rows = e.app.findRecordsByFilter(
            "user_sanctions", "userId = {:u} && active = true", "", 100, 0, { u: id }
          );
          for (const row of rows) {
            row.set("active", false);
            e.app.save(row);
          }
        } catch (err) {
          console.log("[userflags] 解封处罚记录更新失败（不阻断解封）: " + err);
        }
      }
    }
    e.app.save(rec);
    const out = { ok: true, id };
    for (const k of keys) out[k] = k === "bannedUntil" ? rec.getString(k) : rec.getBool(k);
    return e.json(200, out);
  } catch (err) {
    console.log("[userflags] set-user-flag 异常: " + err);
    return e.json(500, { ok: false, error: String(err) });
  }
});
