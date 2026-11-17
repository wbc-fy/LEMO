/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 安全债收口（TODO §2）配套只读通道：users 四特权字段 hidden=true 后
 * （迁移 1795500000），本人/管理员读特权位改走这里，REST 公开面不再返回。
 *   - GET /api/lemo/self-flags：本人四字段（isAdmin/isBanned/bannedUntil/verified）。
 *     消费方：getCurrentUser overlay / checkAdmin / subscribeSelfBan（realtime
 *     payload 亦不含 hidden 字段，事件只作触发器）。
 *   - GET /api/lemo/user-flags?ids=a,b,c：管理员批量（≤50），供 UsersPanel 列表 overlay。
 * 铁律：路径全仓唯一（self-flags/user-flags 新占）；handler 自包含内联；e.json 终止
 * （routerAdd 先例 events.pb.js）；不注册 record 钩子，不碰 guard 回滚链。
 * 写路径不变：setUserFlag/封禁仍走 users update + guard「改值续行」教义。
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